# Design

## Context

`src/app-shell/shellLayout.ts` always reserves `clamp(280px, 34vw, ${rightWidth}px)` plus a `6px` resizer track for `RightPanel` in both `inspect` and `inspect-pinned` layouts, and `src/store/ui/panels.ts` persists `leftWidth`, `rightWidth`, `navSidebarWidth`, and `graphWidthsByRepo`.

`inspector-header-and-menu-polish` (`#774`) already tightened `RightPanel` and `CommitCheckoutBar` (`@[368px]` icon-only Checkout collapse) so the header fits cleanly at `280px`. Adding a permanent collapse button inside that header would steal horizontal width back from narrow panels and add constant visual noise. Instead, the collapse control lives as a hover-reveal floating pill on the vertical resizer seam (`src/components/ui/Resizer.tsx`), invisible at rest and top-aligned with the `48px` header.

## Goals / Non-Goals

**Goals:**
- Persist `rightPanelCollapsed: boolean` (default `false`) alongside panel widths in `src/store/ui/panels.ts` with a hydration sanitizer wired in `src/store/ui.ts`.
- Keep `shellLayoutColumns` as the single source of truth for grid tracks so `App.tsx` never drifts from layout math.
- Keep the collapse trigger completely unobtrusive at rest (zero visual clutter, zero header crowding, `150ms` hover-in delay so quick cursor crossings never flicker it, drag-safe, keyboard-focusable).
- Keep `RightPanelRail` a small, focused, SOLID component (`src/features/changes/RightPanelRail.tsx`) with no new IPC calls — deriving counts and diff stats from existing `useRepo` slices and `useInspectorCommit()`.

**Non-Goals:**
- Supporting drag-to-collapse on the resizer handle.
- Adding a collapse button to the `RightPanel` header or `ActionBar`.
- Adding new Rust commands or changing graph layout computation.

## Decisions

### 1. Engine & State
- **Engine:** None (frontend only; reads existing `useRepo` state: `changes`, `commitFiles`, `selectionDiff`, `wipSelected`, `selectedCommit`, `selectedCommits`, `graph`, `stashes`, `rangeSwapped`).
- **Zustand store (`src/store/ui/panels.ts`):**
  - Export `RIGHT_RAIL_WIDTH = 44`.
  - Add `rightPanelCollapsed: boolean` (default `false`, added to `PERSISTED`).
  - Add `setRightPanelCollapsed: (collapsed: boolean) => void` and `toggleRightPanelCollapsed: () => void`.
  - Export `sanitizeRightPanelCollapsed(value: unknown): boolean` (`value === true`) and wire it in `src/store/ui.ts`'s `merge()` callback so corrupted storage degrades safely to `false`.

### 2. Layout Grid Integration (`src/app-shell/shellLayout.ts` & `src/App.tsx`)
- Extend `ShellLayoutColumnsInput` with `rightPanelCollapsed?: boolean`.
- When `rightPanelCollapsed` is `true`:
  - `inspect`: `minmax(0,1fr) 6px ${RIGHT_RAIL_WIDTH}px` (keeps the exact `6px` card gutter as a non-interactive spacer `<div aria-hidden="true" />` in place of `<Resizer />`).
  - `inspect-pinned`: `${leftTrack} 6px minmax(0,1fr) 6px ${RIGHT_RAIL_WIDTH}px` with `rightTrack = "${RIGHT_RAIL_WIDTH}px"` so `leftTrack` clamps against the collapsed rail width instead of `rightWidth`.
- In `src/App.tsx`:
  - When `rightPanelCollapsed` is `false`: render `<Resizer key="right-resizer" onResize={(dx) => adjustRightWidth(-dx)} collapseAction={{ onClick: () => setRightPanelCollapsed(true), label: t("rightPanel.collapse", { ns: "changes" }), direction: "right" }} />` + `<RightPanel key="right-panel" />`.
  - When `rightPanelCollapsed` is `true`: render `<div key="right-spacer" aria-hidden="true" />` + `<RightPanelRail key="right-panel-rail" />`.

### 3. Non-Distracting Hover-Reveal Collapse Trigger (`src/components/ui/Resizer.tsx`)
- Extend `Resizer` props with an optional, domain-free `collapseAction?: { onClick: () => void; label: string; direction: "left" | "right" }` (no store imports, no git domain knowledge).
- Placement & interaction:
  - Positioned at `absolute top-3 left-1/2 -translate-x-1/2` (vertically centered on the `48px` panel header line, clear of the centered `h-16 max-h-[28%]` drag handle, and sharing the exact vertical anchor of the expand button in `RightPanelRail`).
  - Dimensions: `h-7 w-[22px]` (`22×28px`) pill (`rounded-full border border-black/10 bg-white/95 text-neutral-500 shadow-sm hover:bg-white hover:text-neutral-800 dark:border-white/10 dark:bg-neutral-800/95 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-neutral-100`).
  - Visibility: `opacity-0 delay-0 group-hover:opacity-100 group-hover:delay-150 focus-visible:opacity-100 focus-visible:delay-0 transition-opacity duration-150` — invisible at rest; a `150ms` hover-in delay prevents distracting flashes when crossing from graph to inspector, while leaving fades out immediately.
  - Drag isolation: `onMouseDown={(e) => e.stopPropagation()}` and `cursor-pointer` so clicking the pill never starts a resize drag; when `dragging` is `true`, apply `pointer-events-none opacity-0` immediately.
  - Accessible name (`aria-label={collapseAction.label}`), `title={collapseAction.label}`, and `focusRing`.

### 4. `RightPanelRail` Component (`src/features/changes/RightPanelRail.tsx`)
- Dedicated standalone component (~130–160 lines, well under 200-line ceiling):
  - Same rounded card chrome as `RightPanel` (`flex min-h-0 min-w-0 flex-col items-center overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800`).
  - **Top (`h-12` border-b slot):** `PanelRightOpenIcon` expand button (`aria-label`, `title`, `focusRing`), restoring the panel to `rightWidth`.
  - **Quick-jump icon group:**
    - **WIP button:** Distinct path count from `changes`: `new Set([...changes.staged, ...changes.unstaged, ...(changes.conflicted ?? [])].map((f) => f.path)).size`. Shows an amber count badge when `> 0`. Active highlight when `rightTab === "details"` and (`changesActive` or `route.kind === COMMIT_DIFF_ROUTE.Working`). Click: if `!changesActive`, call `void selectWipGuarded()` (preserves unsaved inline draft guards from `#776`); set `rightTab("details")` and `setRightPanelCollapsed(false)`.
    - **Details button:** Active highlight (`bg-[var(--accent-soft)] text-[color:var(--accent)]`) when `rightTab === "details"` and not on WIP (`Commit`, `Range`, `Selection`, or `WorkingUnion`). Shows a subtle neutral count badge for the active selection's changed-file count (`selectionDiff?.files.length` for range/selection/union, else `commitFiles.length`, when `> 0`). Click sets `rightTab("details")` and expands.
    - **Files button:** Active highlight when `rightTab === "files"`. No diff-count badge (opens `FilesPanel`, the repository/commit file tree browser). Click sets `rightTab("files")` and expands.
  - **Bottom readout (pinned to bottom via `mt-auto`):**
    - Derives active file list (`selectionDiff?.files` for range/selection/union, else `commitFiles`) and sums `file.add` and `file.del` across non-binary files (tracking whether any file has `lineCountTruncated`).
    - When `totalAdd > 0 || totalDel > 0`, renders stacked `+N` (or `+N+` when truncated, emerald) and `-M` (rose) in `font-mono text-[10px]`. Omits stats when `0/0` or binary-only.
    - Compact identity below stats:
      - Commit (`useInspectorCommit().selected`): 4-char mono short SHA (`selected.shortId.slice(0, 4)`).
      - Stash (`useInspectorCommit().selectedStash`): `S#${selectedStash.index}`.
      - Range (`COMMIT_DIFF_ROUTE.Range`): `2..`.
      - Multi-commit / WorkingUnion (`Selection` / `WorkingUnion`): `${selectedCommits.length}×`.

### 5. Localization
- Add `rightPanel.collapse`, `rightPanel.expand`, `rightPanel.railAria`, `rightPanel.wipJump`, `rightPanel.detailsJump`, and `rightPanel.filesJump` to all 6 locale files under `src/lib/i18n/locales/{en,de,es,fr,ru,zh-CN}/changes.json`.

## Risks / Trade-offs

- **Discoverability of a hover-only collapse button** → Mitigated by placing it directly on the existing resizer seam where users already hover to resize the panel, making it keyboard-focusable (`focus-visible:opacity-100`), and giving it a clear tooltip.
- **Draft loss when jumping from rail to WIP** → Mitigated by routing WIP clicks through `selectWipGuarded()` (`src/store/guardedExits.ts`) instead of raw `selectWip()`.
- **Binary-only or truncated file stats** → Omitting `+0/-0` when both sums are zero and appending `+` when `lineCountTruncated` is true avoids misleading numbers.
