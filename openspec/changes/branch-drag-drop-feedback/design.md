# Design

## Context

See `proposal.md` for motivation and GitHub issue #745 for the approved Variant B visual design.

Branch dragging is handled entirely in the frontend by `src/hooks/branchPointerDrag.ts` and `src/lib/branchDragTargets.ts`:
- `CommitRow` stamps `data-branch-drop-target="commit"` (`commitDropTargetAttrs`) and intentionally does **not** subscribe to `useUi((s) => s.draggingFrom)` so starting a drag never re-renders virtualized graph rows.
- `RefPill`, `CombinedRefPill`, and `BranchRow` wire `useBranchRefDrag`, which stamps `data-branch-drop-target="ref"` (`refDropTargetAttrs`) and currently subscribes to `draggingFrom` to apply `DROP_TARGET_RING` to every valid ref at once.
- `branchPointerDrag.ts` is currently 205 lines (just inside the 201–400 look band under `bun run sizes`).
- GitLane's CSP enforces `style-src 'self'` (no runtime `<style>` injection) while permitting inline `style` attributes (`style-src-attr`), and dark mode is class-based (`.gp-root.dark` vs `.gp-root:not(.dark)`).

## Goals / Non-Goals

**Goals:**
- Deliver Variant B visual feedback (dashed inset frame on hovered commit rows, active border/glow on hovered ref targets, dimmed source pill, and target-aware floating ghost `source → target`) in both Light and Dark themes.
- Preserve zero React re-renders per `pointermove` **and** on drag start/end across both `CommitRow` and ref pills (`RefPill`, `CombinedRefPill`, `BranchRow`).
- Keep `branchPointerDrag.ts` lean and well below the size ceiling by isolating DOM feedback mechanics in a dedicated helper module.
- Guarantee zero leaked DOM nodes or stale attributes across all drag exit paths and virtualized row unmounts.

**Non-Goals:**
- No Rust/backend engine or Tauri IPC changes (`libgit2`, `git` CLI, and `forge` are untouched).
- No new Zustand store or new store fields (`useUi.draggingFrom` stays as-is for tests and existing consumers).
- No new npm/bun packages or Tauri plugins (`docs/tauri-plugin-decisions.md` unaffected).
- No graph layout math in JS (graph layout remains in Rust).

## Decisions

### 1. Imperative DOM attributes + CSS instead of Zustand/React hover state
- **Decision:** Track the currently hovered valid target host element imperatively inside `branchPointerDrag.ts` during `pointermove`, toggling `data-branch-drop-active="true"` on at most one element at a time and `data-branch-drag-source="true"` on the drag source element (`event.currentTarget` captured at `pointerdown`). Style both in `src/App.css` using GitLane's existing CSS tokens (`--accent`, `--accent-soft`, `--panel`, `--border`, `--textBright`, `--shadow-pop`).
- **Rationale:** Zero React re-renders on `pointermove`, works identically on virtualized `CommitRow`s and `BranchRow`s, and automatically covers future drag sources (such as worktree pills in `drag-worktree-rebase`).
- **Alternatives considered:** Storing `hoveredDropTarget` in `useUi` Zustand store — rejected because every `CommitRow` would have to subscribe or re-render on hover transitions across large histories.

### 2. Extend `branchDragTargets.ts` to return the matched host element
- **Decision:** Add `findBranchDropTargetMatch(element: Element | null): { host: Element; target: BranchDropDescriptor } | null` in `src/lib/branchDragTargets.ts` (and have `findBranchDropTarget` delegate to it).
- **Rationale:** `branchPointerDrag.ts` needs both the decoded `BranchDropDescriptor` (for `branchDropAllows` and ghost target label) and the exact DOM `host` element (to set/remove `data-branch-drop-active`). Using `closest('[data-branch-drop-target]')` naturally resolves nested targets: hovering a `RefPill` inside a `CommitRow` matches the pill, so only the pill highlights and the enclosing row does not.

### 3. Dedicated cohesive helper `src/hooks/branchDragFeedback.ts`
- **Decision:** Create a small, self-contained imperative controller `createBranchDragFeedback(source, sourceEl)` in `src/hooks/branchDragFeedback.ts` with three methods: `mount(x, y)`, `update(x, y, activeMatch)`, and `destroy()`.
- **Rationale:** Keeps `branchPointerDrag.ts` focused on pointer gesture state, threshold, repo-switch/Escape guards, and click suppression (~220 lines max), while `branchDragFeedback.ts` owns the ghost DOM node creation, viewport clamping, `data-branch-drop-active` / `data-branch-drag-source` toggling, and safe teardown.
- **CSP & theming:** Mount the ghost inside `.gp-root` (falling back to `document.body` in unit tests) so it inherits `.gp-root` CSS variables (`--accent`, `--accent-soft`, `--elev`, `--border`, `--textBright`, dark/light mode). All visual rules live in `src/App.css` under `.branch-drag-ghost*` classes; JS writes only `style.transform = \`translate3d(${x}px, ${y}px, 0)\`` (allowed by `style-src-attr`).

### 4. Remove passive `DROP_TARGET_RING` and `useUi` drag subscription from `useBranchRefDrag` (Variant B)
- **Decision:** Remove the `useUi((s) => s.draggingFrom)` subscription, `isDropTarget` return field, and redundant eligibility computation from `useBranchRefDrag`, remove `DROP_TARGET_RING` from `src/lib/ui.ts`, and drop the passive ring class from `RefPill`, `CombinedRefPill`, and `BranchRow`.
- **Rationale:** Matches Variant B (only the actively hovered valid target highlights via `[data-branch-drop-target="ref"][data-branch-drop-active="true"]`) and eliminates unnecessary React re-renders across every rendered ref pill and navigator row when a drag starts or ends.

### 5. Shared coordinate-based hit-testing (`elementFromPoint`) and scroll re-evaluation
- **Decision:** Share one hit-testing helper `resolveTargetAtPoint(x, y, fallbackTarget)` across `onMove`, capture-phase `onScroll`, and `onUp`:
  1. Call `document.elementFromPoint?.(x, y)` (since the ghost has `pointer-events: none`, it resolves the element visually under the pointer even when implicit pointer capture retargets `e.target` to the drag source).
  2. When `elementFromPoint` is unavailable or returns `null` / `document.documentElement` / `document.body` without a drop target (e.g. in happy-dom unit tests where layout geometry is zero), fall back to `fallbackTarget instanceof Element ? fallbackTarget : null`.
  3. Pass the resolved element to `findBranchDropTargetMatch(el)`. Because `closest("[data-branch-drop-target]")` stops at the innermost target, an invalid nested ref pill returns that ref descriptor, fails `branchDropAllows`, and **never** falls through to its enclosing commit row.
- **Scroll handling:** Track `(lastX, lastY)` on every `pointermove` and register `window.addEventListener("scroll", onScroll, true)` (capture phase catches scrolling inside the virtualized `.graph-scroll` container and `BranchNavigator` list). Because `HistoryWorkspace` configures TanStack Virtual with `useFlushSync: false`, rows scrolled in beyond overscan may not be mounted synchronously during the `scroll` event; therefore `onScroll` schedules a **coalesced `requestAnimationFrame`** (at most one pending callback) that runs `resolveTargetAtPoint(lastX, lastY, null)` post-render to update the active highlight and ghost. `cleanup()` removes the `scroll` listener and cancels any pending `scrollRafId` via `cancelAnimationFrame`.
- **Rationale:** Guarantees the ghost target always agrees with the `pointerup` action-menu destination, eliminates stale targets when scrolling under a stationary cursor, and avoids implicit pointer-capture bugs.

### 6. Bounded ghost width and ellipsis truncation for long branch names
- **Decision:** Constrain `.branch-drag-ghost` with `max-width: min(360px, calc(100vw - 24px))` and apply `min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap` to both `.branch-drag-ghost-source` and `.branch-drag-ghost-target` (with `flex-shrink: 1` on source and a bounded `max-width` on target so neither label can starve the other). Clamp the ghost's `(x + 14, y + 14)` position against `window.innerWidth` / `window.innerHeight` using its measured width/height.
- **Rationale:** Position clamping alone cannot keep a wide pill inside a narrow window; combining bounded max-width + ellipsis with viewport clamping guarantees readability at any window width.

## Risks / Trade-offs

- **CommitRow `::after` pseudo-element for dashed frame** → `CommitRow` already renders a left accent bar as a child `<div className="absolute bottom-0 left-0 top-0 w-[3px]" />` (not `::after`), so using `::after` on `[data-branch-drop-target="commit"][data-branch-drop-active="true"]` with `pointer-events: none; inset: 2px 6px; border: 1.5px dashed var(--accent); border-radius: 6px;` avoids any conflict and causes zero layout shift.
- **Virtualized row unmount during scroll** → `activeHost.removeAttribute(...)` is safe even on a detached `Element`, and capture-phase `onScroll` immediately replaces or clears `activeHost` when the row scrolls away from `(lastX, lastY)`.
- **Existing tests asserting `isDropTarget` in `useBranchRefDrag.test.ts`** → Update `useBranchRefDrag.test.ts` to assert the simplified `dndProps`-only contract (no `useUi` subscription, zero re-renders on `startDrag`/`clearDrag`) and cover eligibility + hover highlight in `branchPointerDrag.test.ts` and `branchDragFeedback.test.ts`.
