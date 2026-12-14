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
- Preserve zero React re-renders per `pointermove` and keep `CommitRow` completely unsubscribed from Zustand drag state.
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

### 4. Quiet non-hovered ref pills (Variant B)
- **Decision:** Remove the blanket passive `DROP_TARGET_RING` class from `RefPill`, `CombinedRefPill`, and `BranchRow` (keep `useBranchRefDrag` returning `isDropTarget` if tests still assert eligibility, or keep `DROP_TARGET_RING` clean — specifically, stop applying `DROP_TARGET_RING` on every non-hovered pill so only `[data-branch-drop-target="ref"][data-branch-drop-active="true"]` lights up on hover).
- **Rationale:** Matches the approved Variant B design: when dragging across a dense graph, lighting up only the hovered target avoids visual noise while making the active landing spot unmistakable.

### 5. Hit-testing during `pointermove`
- **Decision:** Use `e.target instanceof Element ? findBranchDropTargetMatch(e.target) : null` in `onMove` (matching `onUp`). Because the ghost has `pointer-events: none`, `e.target` always resolves the underlying graph row or ref pill without needing extra `document.elementsFromPoint` layout thrashing.
- **Note:** If a virtualized row scrolls out of the DOM while marked active, `activeHost.removeAttribute(...)` is still safe on a detached `Element`, and `isConnected` checks prevent stale references from leaking.

## Risks / Trade-offs

- **CommitRow `::after` pseudo-element for dashed frame** → `CommitRow` already renders a left accent bar as a child `<div className="absolute bottom-0 left-0 top-0 w-[3px]" />` (not `::after`), so using `::after` on `[data-branch-drop-target="commit"][data-branch-drop-active="true"]` with `pointer-events: none; inset: 2px 6px; border: 1.5px dashed var(--accent); border-radius: 6px;` avoids any conflict and causes zero layout shift.
- **Ghost overflowing right/bottom viewport edges** → Clamp `(x + 14, y + 14)` against `window.innerWidth` / `window.innerHeight` using cached/measured ghost dimensions so the target chip stays readable near window edges.
- **Existing tests asserting `isDropTarget` in `useBranchRefDrag.test.ts`** → Keep `isDropTarget` returned by `useBranchRefDrag` (or update only if unused) so existing eligibility unit tests continue passing without churn; add dedicated tests for `branchDragFeedback` and `branchPointerDrag` active-target / ghost lifecycle.
