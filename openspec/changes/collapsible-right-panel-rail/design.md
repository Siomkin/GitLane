# Design

## Context

See `proposal.md` for motivation. Currently `src/app-shell/shellLayout.ts` always reserves `clamp(280px, 34vw, ${rightWidth}px)` plus a `6px` resizer track for `RightPanel` in both `inspect` and `inspect-pinned` layouts, and `src/store/ui/panels.ts` persists `leftWidth`, `rightWidth`, `navSidebarWidth`, and `graphWidthsByRepo`.

This change builds on `inspector-header-and-menu-polish` (which makes the `RightPanel` header compact and `@container`-responsive so adding a `28px` collapse button at the right edge never causes overlap down to `280px`).

## Goals / Non-Goals

**Goals:**
- Persist `rightPanelCollapsed: boolean` (default `false`) alongside panel widths in `src/store/ui/panels.ts`.
- Keep `shellLayoutColumns` as the single source of truth for grid tracks so `App.tsx` never drifts from layout math.
- Keep `RightPanelRail` a small, focused, SOLID component (`src/features/changes/RightPanelRail.tsx`) with no new IPC calls — deriving counts from existing `useRepo` slices.

**Non-Goals:**
- Supporting drag-to-collapse on the resizer handle (explicit toggle button + rail clicks keep behavior predictable).
- Adding new Rust commands or changing graph layout computation.

## Decisions

### 1. Engine & State
- **Engine:** None (frontend only; reads existing `useRepo` state: `status` / `wipCount`, `selectedCommit`, `commitFiles`).
- **Zustand store:** Extend `PanelWidthsSlice` in `src/store/ui/panels.ts` with:
  - `rightPanelCollapsed: boolean` (default `false`, added to `PERSISTED`)
  - `setRightPanelCollapsed: (collapsed: boolean) => void`
  - `toggleRightPanelCollapsed: () => void`
  - Export `RIGHT_RAIL_WIDTH = 44`.

### 2. Layout Grid Integration
- Extend `ShellLayoutColumnsInput` in `src/app-shell/shellLayout.ts` with `rightPanelCollapsed?: boolean`.
- When `rightPanelCollapsed` is `true`:
  - `inspect`: `minmax(0,1fr) ${RIGHT_RAIL_WIDTH}px` (with `gap` or `6px` gutter between center and rail, matching the existing 6px gap between cards: `minmax(0,1fr) 6px ${RIGHT_RAIL_WIDTH}px` using a non-interactive spacer or `gap-x-1.5` so visual card spacing matches the resizer gutter).
  - `inspect-pinned`: `${leftTrack} 6px minmax(0,1fr) 6px ${RIGHT_RAIL_WIDTH}px` with `leftTrack` clamped against `RIGHT_RAIL_WIDTH` instead of `rightWidth`.
- In `src/App.tsx`: when `rightPanelCollapsed` is true, omit `<Resizer key="right-resizer" />` (render a 6px visual spacer or omit resizer track) and render `<RightPanelRail />` instead of `<RightPanel />`.

### 3. `RightPanelRail` Component (`src/features/changes/RightPanelRail.tsx`)
- Dedicated standalone component (~100–130 lines, well under 200-line ceiling):
  - Same rounded card chrome as `RightPanel` (`rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800`).
  - Top: `PanelRightOpen` expand button (`aria-label`, tooltip, `focusRing`).
  - Quick-jump icons:
    - **WIP button:** Shown with amber count badge (`count > 0`); click selects WIP (`selectWip()`), switches `rightTab` to `"details"`, and sets `rightPanelCollapsed(false)`.
    - **Details button:** Active highlight (`bg-[var(--accent-soft)] text-[color:var(--accent)]`) when `rightTab === "details"` and not on WIP; click sets `rightTab("details")` and expands.
    - **Files button:** Shows neutral count badge (`commitFiles.length` when > 0); click sets `rightTab("files")` and expands.
  - Bottom: When a commit is selected, summarizes total additions/deletions from `commitFiles` (`+N` in emerald, `-M` in rose) and a compact 4-char mono SHA below it.

### 4. Collapse Trigger in `RightPanel.tsx`
- Add a `PanelRightClose` icon button at the far right of the `RightPanel` header (beside `Details | Files`), calling `setRightPanelCollapsed(true)`.
- Verify `@container` breakpoint in `CommitCheckoutBar.tsx` still leaves clean room for SHA pill + icon-only Checkout + `Details | Files` + Collapse icon at `280px` (adjust breakpoint slightly to `@[390px]` if needed).

## Risks / Trade-offs

- **Sum of additions/deletions when a commit has binary or truncated files** → Reuse the existing `commitFiles` array stats; if additions and deletions are both `0` (e.g., empty or binary-only commit), omit the `+0/-0` readout and show only the compact short SHA.
- **Dependency on `inspector-header-and-menu-polish`** → Apply `inspector-header-and-menu-polish` first so the narrow header already uses the compact single-row layout before adding the `28px` collapse button.
