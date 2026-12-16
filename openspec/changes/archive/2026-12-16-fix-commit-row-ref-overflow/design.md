# Design

## Context

See [proposal.md](./proposal.md) for motivation and affected files. Currently:
- `src/features/graph/commit-row/refs/refClusterModel.ts` (`buildClusterItems`) sorts refs in priority order: `DetachedHeadPill` (in `RefClusterView.tsx`) → current branch → local branches/groups → remotes → tags, followed by `detachedWorktrees` (`WorktreePill`). Width thresholds and badge limits live in `src/features/graph/columns/refVisibility.ts`.
- `src/features/graph/commit-row/CommitRow.tsx` (211 lines) renders `<RefCluster>` either inside `commit-branch-cell` (`visibility.branchTag`, with `group-hover/branch:w-max` and `group-focus-within/branch:w-max` causing unbounded expansion over sibling columns) or inside the inline message cell (`!visibility.branchTag`, lacking `overflow-hidden`, so `shrink-0` pills push the summary off-screen and slide under `Date` `z-10`).
- `src/components/ui/popover.tsx` introduces a reusable, domain-free shadcn/ui (Base UI) `Popover` primitive (`@base-ui/react/popover`) that portals into `.gp-root ?? document.body` and handles floating anchor positioning, scroll/resize tracking, collision flipping/shifting, focus management, and dismissal automatically.

## Goals / Non-Goals

**Goals:**
- Prevent commit-row ref pills from colliding with `Date` / `SHA`, pushing the commit summary off-screen, or spilling across sibling columns in `Branch / Tag` mode.
- Keep `RefCluster` pure sorting/grouping shared between inline mode, dedicated column mode, and the `+N` overflow popover.
- Reuse `RefPill`, `CombinedRefPill`, `DetachedHeadPill`, and `WorktreePill` inside the popover so all drag, checkout, expand, and context-menu behaviors stay identical without duplicating logic.
- Keep all touched files comfortably under the 400-line ceiling (specifically avoiding growth in `CommitRow.tsx`, currently 211 lines).

**Non-Goals:**
- Backend / Rust changes (`git/graph.rs` layout stays untouched).
- New Zustand store state for popover open/close (local component state inside `RefCluster` / `RefOverflowPopover` suffices, matching `expandedBase` in `RefCluster.tsx` and keeping one popover per trigger).
- Adding new Tauri plugins (`docs/tauri-plugin-decisions.md` unaffected). `@base-ui/react` is added as a frontend UI primitive dependency for the canonical shadcn/ui `Popover`.

## Decisions

### 1. Engine & State Ownership
- **Engine:** Frontend-only React/TypeScript (`src/features/graph/commit-row/` + `src/features/graph/columns/refVisibility.ts`). No Rust `git2` reads, `git` CLI writes, or `forge::context()` providers are involved, and no Tauri IPC commands change.
- **Zustand store:** None added. `RefCluster` continues reading `useRepo` (`headStateOf(s.summary)`) and `WorktreePill` / `RefPill` continue calling `useUi` (`openMenu`) and `useRepo` (`checkoutBranch` / `checkoutRemoteBranch`). Popover open state lives locally inside `RefOverflowPopover.tsx` (controlled shadcn/ui Base UI `<Popover>`), closing on `Escape`, outside press, or unmount when the virtualized row scrolls out of view.

### 2. Priority Capping Strategy (Fixed Priority Cap + Cell Clipping Guard)
- **Decision:** Add a pure helper (`partitionClusterDisplay` in `src/features/graph/commit-row/refs/refClusterModel.ts`, paired with width caps in `src/features/graph/columns/refVisibility.ts`) that partitions the prioritized display items (`hasDetachedHead`, `items`, `detachedWorktrees`) into `visible` (capped at `DEFAULT_COLUMN_MAX_VISIBLE = 2` in dedicated `Branch / Tag` mode or `DEFAULT_INLINE_MAX_VISIBLE = 3` in inline mode — via the `maxVisible` prop passed by `CommitRow`, keeping `DetachedHeadPill` + current branch visible first) and `overflowCount` (exact count of remaining items not shown on the row).
  - Wait on edge case: when `items.length + worktreeCount + detachedCount <= maxVisible`, `overflowCount === 0` and no `+N` pill renders; when it exceeds `maxVisible`, `visible` keeps `maxVisible - 1` priority items (always at least 1 if `maxVisible >= 1`, e.g., `Detached HEAD` or current branch + top priority pill) plus the `+N` button, or keeps up to `2` priority items + `+N` badge (so `+N` represents `total - visibleCount`, matching the Doop spec: e.g. `main`, `v2.10.0`, `+12` for 14 total items).
- **Why over ResizeObserver per-row measurement:** Virtualized `HistoryWorkspace` renders dozens of rows while scrolling at 60fps; per-row DOM measurement (`ResizeObserver` / `getBoundingClientRect` loops) adds layout thrashing. A deterministic priority cap in pure TypeScript combined with `overflow-hidden` on the inline message cell (`CommitRow.tsx`) and bounded `overflow-hidden` on `commit-branch-cell` guarantees zero overlap at any window width with O(1) cost per row.
- **Dedicated `Branch / Tag` column (`visibility.branchTag`):** Tighten the width-aware cap (`< 180px` → `1`, `180–279px` → `2`, `>= 280px` → `3`) and place `+N` at the **leading (left) edge** of `ref-cluster` (`[+N] [pill...]`) so it stays 100% stationary at `x = 8px` while hovering or focusing the cell (`group-hover/branch` / `group-focus-within/branch`) expands the capped pill(s) smoothly rightward within `max-w-[min(520px,65vw)]` (`max-w-[min(460px,55vw)]` per pill) over an opaque `before:` backdrop, with plain native `title` attributes as fallback alongside the bounded hover-expand and `+N` popover.

### 3. `+N` Overflow Trigger & shadcn/ui Base UI Popover (`src/components/ui/popover.tsx` + `RefOverflowPopover.tsx`)
- **Decision:** Build a canonical, domain-free shadcn/ui (Base UI) primitive in `src/components/ui/popover.tsx` on top of `@base-ui/react/popover` (`Popover`, `PopoverTrigger`, `PopoverContent`, `PopoverHeader`, `PopoverTitle`, `PopoverDescription`, `PopoverClose`, `PopoverArrow`), and compose it inside `src/features/graph/commit-row/refs/overflow/RefOverflowPopover.tsx` (with `RefOverflowPopoverBody.tsx`, `RefOverflowSection.tsx`, `RefOverflowItems.tsx`, `overflowDismissal.ts`, and `useOverflowDrag.ts`, keeping `RefCluster.tsx` and `CommitRow.tsx` small and modular).
- **Portal, Positioning & Dismissal:** `PopoverContent` composes `PopoverPrimitive.Portal` (defaulting `container` to `document.querySelector<HTMLElement>(".gp-root") ?? document.body`), `PopoverPrimitive.Positioner` (`side="bottom"`, `align="start"`, `sideOffset={6}`, `collisionPadding={8}`), and `PopoverPrimitive.Popup` with Base UI's automatic scroll/resize anchor tracking, flip/shift collision avoidance, focus management, `Escape`, outside-press dismissal, and `origin-(--transform-origin)` entry/exit transitions. `RefOverflowPopover` guards `onOpenChange(nextOpen, eventDetails)` by calling `eventDetails.cancel()` when `!nextOpen`, `eventDetails.reason` is `"outside-press" | "escape-key" | "focus-out"`, and `useUi.getState().menu !== null`, so right-clicking a pill inside the popover never prematurely tears down the popover while a context menu is active.
- **Grouping:** Inside the popover, group all refs on the commit into:
  - **Branches** (detached HEAD if present, local branches / `CombinedRefPill`s, remote-tracking refs)
  - **Tags** (all `Tag` refs)
  - **Worktrees** (all `DetachedWorktreeAt` pills)
  Omit empty sections. Bound the popover body with `max-h-[260px] overflow-y-auto` so commits with 30+ refs stay usable without overflowing the viewport.
- **i18n & Styling:** Add section/button labels to `src/lib/i18n/locales/{en,zh-CN,...}/graph.json` (`rows.refOverflow.*`), using GitLane's CSS tokens from `src/App.css` (`--bg`, `--elev`, `--border2`, `--sep`, `--text`, `--text2`, `--text3`, `--chip`, `--chipBd`, `--btnHover`, `--shadow-pop`, `--accent`, `--accent-soft`) and `focus-visible:ring-2 focus-visible:ring-[var(--accent)]`.

### 4. Inline Cell & Dedicated Column CSS Guard
- In `CommitRow.tsx`:
  - Inline message cell (`!visibility.branchTag`): add `overflow-hidden` to `"z-10 flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden px-3.5"` so even a very long single branch pill + `+N` + summary can never overflow under `Date` (`z-10`).
  - Dedicated column (`visibility.branchTag`): keep `overflow-hidden` at rest with the right-edge fade mask, anchor `+N` at the leading (left) edge with `max-w-full` on `ref-cluster` and `shrink` on `ref-cluster-pills`, and bound hover/focus expansion rightward to `max-w-[min(520px,65vw)]` (`max-w-[min(460px,55vw)]` per pill) over the opaque `before:` backdrop.

## Risks / Trade-offs

- **[Risk] Right-clicking a pill inside the popover opens a global `useUi` context menu outside the popover DOM tree; a naive `pointerdown` outside-click handler could close the popover before or during context-menu interaction** → Mitigation: check `useUi.getState().menu !== null` (or skip dismissing on right-click / when a context menu is active) and close the popover cleanly once the action finishes or on `Escape` / left-click outside when no context menu is open.
- **[Risk] Narrow `Branch / Tag` column widths (user-resized down to min width) might clip the second pill or `+N` badge** → Mitigation: derive `maxVisible` from mode (`inline` vs `branchTag` width) and render `+N` with `shrink-0` while letting preceding branch pill `min-w-0` truncate if needed so `+N` stays visible and clickable.
- **[Risk] Existing test `"relocates refs into the Branch / Tag column..."` or drag/click tests in `CommitRow.test.tsx`** → Mitigation: keep `maxVisible >= 2` in inline mode for small ref counts so single-ref and 2-ref rows behave identically to today, and add explicit unit tests for 12+ tag overflow, `overflow-hidden`, bounded dedicated column, popover grouping, and `Escape` / outside-click dismissal.
