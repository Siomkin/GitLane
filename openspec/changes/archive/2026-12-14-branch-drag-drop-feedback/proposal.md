# Proposal

**Jira:** None (GitHub issue #745)

**Processes touched:** Frontend (`src/`) only — TypeScript + CSS. No Rust backend or Tauri IPC changes.

## Why

When dragging a branch ref onto another commit in the history graph, there is no clear visual indication of what is being dragged or which commit will receive the drop:

- **Bare commit rows have no drop-target visual state:** `CommitRow` attaches `data-branch-drop-target="commit"` and stays unsubscribed from `draggingFrom` so drag starts do not re-render every visible row, leaving hovered bare commits indistinguishable from normal unselected rows.
- **No floating drag ghost:** Since PR #718 moved branch dragging off HTML5 `dataTransfer` onto a pointer controller (`src/hooks/branchPointerDrag.ts`) to support OS folder drops, the browser's translucent drag ghost disappeared — only `cursor: move` remains, and targets are hit-tested only on `pointerup`.
- **Ref pills lack active-hover emphasis:** Every eligible `RefPill`, `CombinedRefPill`, and navigator `BranchRow` lights up equally with `DROP_TARGET_RING` on drag start, without distinguishing the specific target currently under the pointer.

## What Changes

Adopt refined **Variant B (Dotted Frame + Target-Aware Ghost)** driven imperatively from `branchPointerDrag.ts` during `pointermove` with zero React re-renders:

- **Active hovered commit-row feedback:** Hit-test pointer coordinates on `pointermove`, capture-phase `scroll`, and scoped virtualized DOM mutations using a shared `document.elementFromPoint(x, y)` helper + `findBranchDropTargetMatch` + `branchDropAllows` (the same path used on `pointerup`), toggling `data-branch-drop-active="true"` on the single currently hovered valid drop target host. Style hovered commit rows with a smooth-fading (`120ms ease-out`) neutral wash and `1.5px` dotted accent inset border — clearly distinct from an accent-tinted selected row, with zero layout shift.
- **Active hovered ref-pill / navigator-row feedback & zero ref-pill re-renders:** Style hovered ref targets (`[data-branch-drop-target="ref"][data-branch-drop-active="true"]`) with a crisp `1px` accent border, `accent-soft` fill, and subtle `1.5px` halo (`1px` inset ring on borderless navigator rows, and a surface-cutout double ring + subtle brightness lift on solid-accent current branch pills) with smooth transitions and a neutral `grabbing` cursor. Remove the blanket passive `DROP_TARGET_RING`, redundant `droppable` option, and `useUi((s) => s.draggingFrom)` subscription from `branchRefDragProps` so neither commit rows nor ref pills re-render on drag start or end.
- **Dimmed drag source:** Mark the dragged source element with `data-branch-drag-source="true"` while a drag is active (reduced opacity + `1px` dashed accent outline) and restore dimming if the source row unmounts and remounts within its originating virtualized surface.
- **Target-aware floating drag ghost:** Mount a lightweight `pointer-events: none` fixed ghost pill following the pointer (`transform: translate3d(...)`, clamped inside viewport bounds with bounded `max-width` and ellipsis truncation on both source and target labels) showing the dragged ref name and, whenever hovering a valid drop target, an inline `→ <target>` chip (`→ a4e2c19` for a commit row, `→ fix/race-cleanup` for a ref pill).
- **Clean lifecycle teardown:** Remove the ghost element, `data-branch-drop-active`, and `data-branch-drag-source` on `pointerup`, `pointercancel`, `Escape`, window `blur`, repo switch, or external `draggingFrom` clear.

## Capabilities

### New Capabilities

- `graph/drag-feedback`: Live visual feedback during pointer-driven branch drags across commit rows and ref targets (hovered target highlight, dimmed source affordance, and target-aware floating drag ghost).

### Modified Capabilities

_(None — existing drop eligibility rules and ActionMenu opening behavior remain unchanged.)_

## Non-goals

- Changing drop-eligibility rules (`branchDropAllows`) or which actions appear in `ActionMenu`.
- Making bare commits or tags draggable sources.
- Adding React state or Zustand subscriptions to `CommitRow` (must remain zero re-renders per `pointermove`).
- Auto-scrolling the virtualized graph container during drag (separate future enhancement if needed).
- Implementing worktree drag sources (tracked separately in `drag-worktree-rebase`, which will automatically inherit this controller feedback).

## Secrets, Auth & IPC Risk

- **None:** Pure frontend DOM/CSS gesture feedback. No Tauri commands, Rust changes, network calls, or secrets/tokens are involved.
- **CSP compliance:** All static styling uses Tailwind v4 utilities and `@apply` rules compiled into `src/App.css` (covered by `style-src 'self'`); only the ghost's live `transform` coordinate is written as an inline `style` attribute (permitted by `style-src-attr`, matching `dndFeedback.css`).

## Existing Patterns to Copy

- Pointer drag controller & lifecycle cleanup: `src/hooks/branchPointerDrag.ts`
- Drop-target DOM attribute encoding & hit-testing: `src/lib/branchDragTargets.ts`
- CSP-safe CSS-driven drag feedback styling: `src/App.css` (`.branch-pointer-drag-active`) and `src/components/chrome/repo-tabs/dndFeedback.css`

## Impact

- **Frontend:** `src/hooks/branchPointerDrag.ts`, new cohesive helper `src/hooks/branchDragFeedback.ts` (ghost + active/source DOM attribute controller), `src/lib/branchDragTargets.ts` (host match, coordinate hit-testing, and drag surface markers), `src/lib/ui.ts` (remove unused `DROP_TARGET_RING`), `src/App.css`, `src/features/graph/HistoryWorkspace.tsx`, `src/features/graph/commit-row/RefPill.tsx`, `src/features/graph/commit-row/CombinedRefPill.tsx`, `src/components/navigation/branch-navigator/BranchNavigator.tsx`, `src/components/navigation/branch-navigator/rows/BranchRow.tsx`, `src/hooks/branchRefDragProps.ts`, and unit tests.
