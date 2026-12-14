# Design

## Context

See `proposal.md` for motivation and GitHub issue #745 for the refined Variant B visual design.

Branch dragging is handled entirely in the frontend by `src/hooks/branchPointerDrag.ts`, `src/hooks/branchDragFeedback.ts`, and `src/lib/branchDragTargets.ts`:
- `CommitRow` stamps `data-branch-drop-target="commit"` (`commitDropTargetAttrs`) and intentionally does **not** subscribe to `useUi((s) => s.draggingFrom)` so starting a drag never re-renders virtualized graph rows.
- `RefPill`, `CombinedRefPill`, and `BranchRow` wire `branchRefDragProps`, which stamps `data-branch-drop-target="ref"` (`refDropTargetAttrs`) and no longer subscribes to `draggingFrom`.
- `HistoryWorkspace` and `BranchNavigator` stamp `data-branch-drag-surface` (`dragSurfaceAttrs("graph" | "navigator")`) on their persistent virtualized scroll containers.
- GitLane's CSP enforces `style-src 'self'` (no runtime `<style>` injection) while permitting inline `style` attributes (`style-src-attr`), and dark mode is class-based (`.gp-root.dark` vs `.gp-root:not(.dark)`).

## Goals / Non-Goals

**Goals:**
- Deliver refined Variant B visual feedback in both Light and Dark themes: calm neutral wash + smooth-fading `1.5px` dotted accent inset border on hovered commit rows (distinct from accent-tinted selected rows), crisp `1px` active border/tint/subtle halo on hovered ref targets (surface-cutout double ring + subtle brightness lift on solid-accent current branch pills), `1px` dashed dimmed source pill, neutral `grabbing` cursor, smooth drag-scoped transitions (`prefers-reduced-motion` aware), and a target-aware floating ghost `source → target` with untruncated 7-char commit SHAs and `120ms` opacity fade-in.
- Preserve zero React re-renders per `pointermove` **and** on drag start/end across both `CommitRow` and ref pills (`RefPill`, `CombinedRefPill`, `BranchRow`).
- Keep `branchPointerDrag.ts` lean and well below the size ceiling by isolating DOM feedback mechanics in `branchDragFeedback.ts`.
- Guarantee zero leaked DOM nodes, observers, or stale attributes across all drag exit paths and virtualized row unmounts/remounts.

**Non-Goals:**
- No Rust/backend engine or Tauri IPC changes (`libgit2`, `git` CLI, and `forge` are untouched).
- No new Zustand store or new store fields (`useUi.draggingFrom` stays as-is for tests and existing consumers).
- No new npm/bun packages or Tauri plugins (`docs/tauri-plugin-decisions.md` unaffected).
- No graph layout math in JS (graph layout remains in Rust).

## Decisions

### 1. Imperative DOM attributes + Tailwind v4 (`@apply` + utilities) instead of Zustand/React hover state
- **Decision:** Track the currently hovered valid target host element imperatively inside `branchPointerDrag.ts`, toggling `data-branch-drop-active="true"` on at most one element at a time and `data-branch-drag-source="true"` on the drag source element (`event.currentTarget` captured at `pointerdown`). Style those three cross-component attribute states in `src/App.css` using concise Tailwind v4 `@apply` rules with GitLane's CSS tokens (`--accent`, `--accent-soft`, `--row-tint`), scoping `140ms ease-out` transitions to `.branch-pointer-drag-active` (zero idle cost, disabled under `prefers-reduced-motion: reduce`). Style the floating ghost pill directly with Tailwind v4 utilities in `src/hooks/branchDragFeedback.ts`.
- **Rationale:** Zero React re-renders on `pointermove`, keeps `App.css` concise without duplicating `data-[branch-drop-active=true]:` prefixes across components, and automatically covers future drag sources (such as worktree pills in `drag-worktree-rebase`).
- **Alternatives considered:** Storing `hoveredDropTarget` in `useUi` Zustand store — rejected because every `CommitRow` would have to subscribe or re-render on hover transitions across large histories.

### 2. Extend `branchDragTargets.ts` with host matching, coordinate hit-testing, and surface markers
- **Decision:** Export `findBranchDropTargetMatch(element: Element | null): BranchDropTargetMatch | null`, `resolveBranchDropTargetAtPoint(x, y, fallbackTarget)`, `DROP_TARGET_ACTIVE_ATTR`, `DRAG_SOURCE_ATTR`, `DRAG_SURFACE_ATTR`, and `dragSurfaceAttrs("graph" | "navigator")` in `src/lib/branchDragTargets.ts`; remove the unused `findBranchDropTarget` wrapper.
- **Rationale:** `branchPointerDrag.ts` needs both the decoded `BranchDropDescriptor` (for `branchDropAllows` and ghost target label) and the exact DOM `host` element (to set/remove `data-branch-drop-active`). Using `closest('[data-branch-drop-target]')` naturally resolves nested targets: hovering a `RefPill` inside a `CommitRow` matches the pill, so only the pill highlights and the enclosing row does not.

### 3. Dedicated cohesive helper `src/hooks/branchDragFeedback.ts`
- **Decision:** Create a self-contained imperative controller `createBranchDragFeedback(source, sourceEl)` in `src/hooks/branchDragFeedback.ts` backed by a single `MountedFeedback | null` state object and four methods: `mount(x, y, activeMatch?)`, `update(x, y, activeMatch)`, `syncSource()`, and `destroy()`.
- **Rationale:** Keeps `branchPointerDrag.ts` focused on pointer gesture state, threshold, repo-switch/Escape guards, and click suppression, while `branchDragFeedback.ts` owns ghost DOM creation, single-pass threshold mounting, cached ghost dimensions (`width`/`height`/`viewportWidth`/`viewportHeight`, remeasured only when target content or viewport size changes so steady `pointermove` does zero layout reads), `data-branch-drop-active` / `data-branch-drag-source` toggling, scoped source remount recovery (`syncSource()`), and safe teardown.
- **CSP & theming:** Mount the ghost inside `.gp-root` (falling back to `document.body` in unit tests) so it inherits `.gp-root` CSS variables (`--accent`, `--accent-soft`, `--elev`, `--bg`, `--textBright`, `--shadow-pop`, dark/light mode). All visual styling uses compiled Tailwind v4 utilities; JS writes only `style.transform = \`translate3d(${x}px, ${y}px, 0)\`` (allowed by `style-src-attr`).

### 4. Remove passive `DROP_TARGET_RING`, `useUi` drag subscription, and redundant `droppable` option from `branchRefDragProps`
- **Decision:** Remove the `useUi((s) => s.draggingFrom)` subscription, `isDropTarget` return field, redundant `droppable` option, and eligibility computation from `branchRefDragProps`, remove `DROP_TARGET_RING` from `src/lib/ui.ts`, and drop the passive ring class from `RefPill`, `CombinedRefPill`, and `BranchRow`.
- **Rationale:** Matches refined Variant B (only the actively hovered valid target highlights via `[data-branch-drop-target="ref"][data-branch-drop-active="true"]`) and eliminates unnecessary React re-renders across every rendered ref pill and navigator row when a drag starts or ends.

### 5. Shared coordinate hit-testing (`elementFromPoint`), capture-phase scroll, and scoped `MutationObserver`
- **Decision:** Share one hit-testing helper `resolveBranchDropTargetAtPoint(x, y, fallbackTarget)` across `onMove`, scroll/mutation refresh, and `onUp`:
  1. Call `document.elementFromPoint?.(x, y)` (since the ghost has `pointer-events: none`, it resolves the element visually under the pointer even when implicit pointer capture retargets `e.target` to the drag source).
  2. When `elementFromPoint` is unavailable or returns `null` / `document.documentElement` / `document.body` without a drop target (e.g. in happy-dom unit tests where layout geometry is zero), fall back to `fallbackTarget instanceof Element ? fallbackTarget : null`.
  3. Pass the resolved element to `findBranchDropTargetMatch(el)`. Because `closest("[data-branch-drop-target]")` stops at the innermost target, an invalid nested ref pill returns that ref descriptor, fails `branchDropAllows`, and **never** falls through to its enclosing commit row.
- **Scroll & virtualized DOM observation:** Track `(lastX, lastY)` on every `pointermove`, register capture-phase `window.addEventListener("scroll", onScroll, true)`, and attach a `MutationObserver` (`{ childList: true, subtree: true }`) strictly to `[data-branch-drag-surface]` containers (`HistoryWorkspace` and `BranchNavigator`) while a drag is active. Both feed one coalesced `requestAnimationFrame` refresh so rows committed after the initial `scroll` frame under TanStack Virtual's `useFlushSync: false` still update the active target and ghost without pointer movement. Only `MutationObserver` sets `sourceSyncPending` so `feedback.syncSource()` runs exclusively after DOM mutations (zero DOM scans on `pointermove`). `cleanup()` removes the `scroll` listener, disconnects `surfaceObserver`, and cancels any pending rAF.
- **Rationale:** Guarantees the ghost target always agrees with the `pointerup` action-menu destination, eliminates stale targets after deferred virtualized renders, restores source dimming on scroll-away/scroll-back remounts within the originating surface only, and avoids implicit pointer-capture bugs.

### 6. Bounded ghost width and ellipsis truncation for long branch names
- **Decision:** Constrain the ghost with `max-w-[min(360px,calc(100vw-24px))]` and apply `min-w-0 shrink truncate` to both source and target spans (`max-w-[min(170px,45vw)]` on ref targets, `data-[target-kind=commit]:shrink-0` on commit short SHAs so 7-char SHAs stay untruncated even for very long source branch names). Clamp `(x + 14, y + 14)` against cached `viewportWidth` / `viewportHeight` using cached ghost dimensions.
- **Rationale:** Position clamping alone cannot keep a wide pill inside a narrow window; combining bounded max-width + ellipsis with viewport clamping guarantees readability at any window width.

## Risks / Trade-offs

- **Drag-scoped CSS transitions** → Transitions on commit rows and ref targets are scoped to `.branch-pointer-drag-active` so idle rows pay zero style/transition cost, and `@media (prefers-reduced-motion: reduce)` disables all drag transitions and fade-in animations.
- **Virtualized row unmount/remount during scroll** → `activeHost.removeAttribute(...)` is safe on detached elements; `MutationObserver` on `[data-branch-drag-surface]` handles deferred `useFlushSync: false` commits and triggers `syncSource()` scoped to the originating surface so a remounted source pill regains dimming without affecting sibling surfaces.
- **Existing tests asserting `isDropTarget` in `branchRefDragProps.test.ts`** → Updated `branchRefDragProps.test.ts` to assert the simplified `dndProps`-only contract (zero re-renders on `startDrag`/`clearDrag`) and covered eligibility, hover highlights, virtualization, and remount recovery in `branchPointerDrag.test.ts`, `branchDragFeedback.test.ts`, and `branchDragTargets.test.ts`.
