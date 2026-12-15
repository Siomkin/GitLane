# Design

## Context

See [proposal.md](proposal.md) for the root-cause analysis of issue #749 (macOS WKWebView fast-scroll blanking on the commit history graph).

Architectural constraints shaping this design:
- **Engine & IPC:** None touched. Graph layout stays in Rust (`src-tauri/src/git/graph/`); the frontend remains a pure canvas painter and virtualized row renderer. No IPC commands, Rust modules, Tauri plugins, or JS packages are added (`docs/tauri-plugin-decisions.md` unaffected).
- **Virtualization owner:** `@tanstack/react-virtual` owns history row virtualization (`docs/rules/architecture-rules-react.md` §2). Keep `useFlushSync: false` because `@tanstack/virtual-core`'s `maybeNotify` passes `sync = isScrolling` (`true`) during `_willUpdate` layout passes while scrolling, which triggers React 19 `flushSync` lifecycle warnings if enabled.
- **Zustand stores:** Existing `useRepo` and `useUi` stores only (no new store, no new slice, no store schema changes). Read-only selectors are hoisted from hot per-row leaves into `HistoryWorkspace`.
- **Size ceiling (`bun run sizes`, hard limit 400 lines):**
  - `HistoryWorkspace.tsx`: 346 lines → keep under ~370 by placing stable canvas-window math in a new pure module `src/features/graph/graphCanvasWindow.ts` and detached-worktree map construction in `src/features/graph/commit-row/useDetachedWorktrees.ts` (currently 45 lines).
  - `GraphLayer.tsx`: 389 lines → near the 400-line ceiling; keep edits minimal (`useEffect` → `useLayoutEffect`, net ~0 lines). No folder split needed.
  - `CommitRow.tsx`: 211 lines, `NodeHoverCard.tsx`: 207 lines, `HistoryRowItem.tsx`: 150 lines, `RefCluster.tsx`: 67 lines → all stay well below 400 lines.
- **Coverage ratchet (`scripts/coverage-baseline.json`):** `CommitRow.tsx` (100%), `RefCluster.tsx` (100%), `GraphLayer.tsx` (99.3%), `NodeHoverCard.tsx` (96%), and `HistoryWorkspace.tsx` (95.3%) have tight line-coverage floors. Avoid dead fallback branches and test every new branch directly.

## Goals / Non-Goals

**Goals:**
- Provide enough pre-rendered virtual row and canvas runway (`HISTORY_OVERSCAN_ROWS = 24`) to absorb macOS WKWebView asynchronous wheel-scroll bursts without blanking.
- Eliminate canvas backing-store reallocations during scroll across the entire history (including top and bottom overscan ramps).
- Keep the canvas bitmap and its container `top` offset synchronized in the same paint frame (`useLayoutEffect`).
- Reduce main-thread JS mount cost and WKWebView style/paint work for newly mounted `CommitRow` items during fast scroll.

**Non-Goals:**
- Dynamic velocity-based overscan (see Decisions #1).
- Offscreen double-buffering or `requestAnimationFrame`-deferred canvas repaints (see Decisions #3).
- Switching row positioning from `top` to `transform: translate3d` (see Decisions #5).

## Decisions

### 1. Static overscan of `24` rows instead of velocity-adaptive overscan
- **Decision:** Raise `HISTORY_OVERSCAN_ROWS` in `HistoryWorkspace.tsx` from `8` to `24`.
- **Rationale:** At 34–40 px row height, 24 overscan rows yield 816–960 px of pre-rendered runway in both directions (~3× the current ~272 px), which covers typical macOS mouse-wheel momentum bursts before React's next commit lands. On a 10,000-commit repo with a 900 px viewport, mounted rows stay bounded at ~72–75 rows.
- **Alternatives rejected:** Velocity-adaptive overscan (e.g., 8 → 32 → 8) is still at `8` on the initial fast wheel burst (too late to stop the first white flash), changes `canvasHeight` mid-scroll (forcing backing-store reallocations), and requires extra scroll listeners/timers that violate the `@tanstack/react-virtual`-only virtualization rule.

### 2. Pure stable canvas-window calculation (`src/features/graph/graphCanvasWindow.ts`)
- **Decision:** Add a pure helper `computeGraphCanvasWindow({ firstItemStart, lastItemEnd, scrollMargin, scrollViewportHeight, surfaceHeight, rowHeight, overscanRows }) -> { top, height }`:
  - `mountedTop = Math.max(0, firstItemStart - scrollMargin)`
  - `mountedEnd = Math.max(mountedTop + rowHeight, lastItemEnd - scrollMargin)`
  - `mountedHeight = mountedEnd - mountedTop`
  - `visibleRows = Math.max(1, Math.ceil(scrollViewportHeight / rowHeight))`
  - `targetHeight = Math.min(surfaceHeight, (visibleRows + 1 + 2 * overscanRows) * rowHeight)`
  - `height = Math.min(surfaceHeight, Math.max(rowHeight, mountedHeight, targetHeight))`
  - `top = Math.max(0, Math.min(mountedTop, surfaceHeight - height))`
- **Rationale:** Previously `viewportHeight` was `lastVirtualItem.end - firstVirtualItem.start`, which grew row-by-row from `visible + 8` at scrollTop 0 to `visible + 16` after scrolling 8 rows (and shrank symmetrically near the bottom), reallocating and clearing the canvas bitmap on every scroll tick near the edges. With `computeGraphCanvasWindow`, `height` stays constant from row 0 through row `N - 1` for any fixed viewport height, density, and history length, while still guaranteeing `[top, top + height]` covers `[mountedTop, mountedEnd]` and stays within `[0, surfaceHeight]`.
- **Scroll viewport height source:** Read `virtualizer.scrollRect?.height ?? rowHeight` (already maintained by TanStack Virtual's ResizeObserver — no new observer needed).
- **Canvas size safety:** Even on a 1440 px tall viewport at 40 px density and 24 overscan rows (`(36 + 1 + 48) * 40 = 3400` CSS px; 6800 device px at 2× DPR), the backing store stays well below WebKit's 16,384 px canvas dimension ceiling.
- **Note on `useAutoLoadHistory`:** Pass the actual viewport height (or mounted span) cleanly; `useAutoLoadHistory` uses `Math.ceil(viewportHeight / rowHeight)` to prefetch one rendered window ahead of the trailing boundary. Passing the stable `canvasWindow.height` prefetches slightly earlier (still bounded and guarded by `mountedRowCount >= rowCount`), or we can pass `mountedWindowHeight` so auto-load timing stays unchanged — keeping `mountedWindowHeight` for `useAutoLoadHistory` avoids altering paging tests or behavior.

### 3. Paint `GraphLayer` in `useLayoutEffect` instead of `useEffect`
- **Decision:** Replace `useEffect` with `useLayoutEffect` for the canvas draw effect in `src/features/graph/GraphLayer.tsx`.
- **Rationale:** React updates the wrapper's `style={{ top: viewportTop, height: canvasHeight }}` synchronously during DOM commit. Running the canvas redraw in `useEffect` leaves a post-commit / post-paint window where WKWebView composites the old bitmap shifted to the new `viewportTop`. `useLayoutEffect` runs synchronously after DOM commit and before browser paint, keeping DOM position and canvas pixels locked to the same frame.
- **Alternatives rejected:**
  - *Offscreen canvas double-buffering:* `clearRect` and all stroke/node draws already execute in a single synchronous JS turn — the browser never paints a mid-redraw cleared canvas. An offscreen canvas adds a full-surface `drawImage` blit every scroll frame for zero benefit.
  - *`requestAnimationFrame` scheduling:* Defers painting even later than `useEffect`, guaranteeing at least 1 frame of stale canvas position after React moves `top`.

### 4. Hoist per-row store lookups and skip bare-row ref-rail overhead
- **Decision:**
  1. Remove the unused `useTranslation("graph")` call from `CommitRow.tsx`.
  2. Export a pure helper `buildDetachedWorktreesByOid(worktrees, summary, dirtyWorktrees): ReadonlyMap<string, DetachedWorktreeAt[]>` from `src/features/graph/commit-row/useDetachedWorktrees.ts` (keeping `useDetachedWorktreesAt` intact for standalone callers if needed, or delegating through the shared helper).
  3. In `HistoryWorkspace.tsx`, subscribe once to `worktrees`, `dirtyWorktrees`, `showCommitNodeIcons`, `identityColors`, and derive `detachedHeadOid` (from `headStateOf(summary)`) and memoized `detachedWorktreesByOid`. Pass `showCommitNodeIcons`, `identityColors`, `isDetachedHead`, and `detachedWorktrees` down via `HistoryRowItem` → `CommitRow` → `NodeHoverCard` / `RefCluster` (as optional props with clean store fallback only where standalone unit tests mount `CommitRow` / `NodeHoverCard` directly without `HistoryWorkspace`, keeping 100% line coverage).
  4. In `CommitRow.tsx`, compute `hasRefs = commit.refs.length > 0 || (detachedWorktrees?.length ?? 0) > 0 || isDetachedHead`. When `hasRefs` is `false` (90%+ of commits):
     - Omit `<RefCluster />` completely (zero child hooks/elements mounted).
     - Render the Branch / Tag cell (when `visibility.branchTag` is true) as a plain width-sized `<div data-testid="commit-branch-cell" className="shrink-0" style={{ width: cssWidths.branchTag }} />` without `[mask-image:linear-gradient(...)]` or the 6 `has-[>*]:group-hover/branch:...` (`:has()`) CSS selectors.
  5. Note on `CommitRow` `memo` stability: `EMPTY_DETACHED_WORKTREES` module-level frozen empty array ensures `detachedWorktreesByOid.get(commit.id) ?? EMPTY_DETACHED_WORKTREES` has a stable identity across renders so `React.memo(CommitRow)` never busts when unrelated worktrees change.

### 5. CSS containment without per-row GPU layer explosion
- **Decision:** Add `[contain:layout_style_paint]` to `CommitRow`'s outer `div`.
- **Rationale:** Verified against the row's visual affordances:
  - `focusRing` (`src/lib/ui.ts`) uses `focus-visible:ring-inset`, so it paints strictly inside the row border box.
  - `NodeHoverCard` portals its floating tooltip into `.gp-root`, so `contain: paint` on `CommitRow` never clips it.
  - Expanded Branch / Tag pills (`w-max overflow-visible`) stay horizontally within the full-width row box and vertically within the 34–40 px row height (22 px pill + 6–9 px vertical clearance).
  - Isolating layout, style, and paint prevents mounting/unmounting virtual rows from invalidating sibling rows or the full surface in WKWebView.
- **Alternatives rejected:**
  - `content-visibility: auto`: fights TanStack Virtual and causes blank paint flashes in WebKit as rows enter the viewport.
  - `transform: translate3d(0, top, 0)` + `will-change: transform` on every row: promotes ~70 rows into separate GPU backing layers in WKWebView, increasing tile upload latency on scroll and breaking existing `style.top` assertions (`HistoryWorkspace.test.tsx`).

## Risks / Trade-offs

- **[Higher mounted row count (~72 rows vs ~26 rows on tall viewports)]** → Mitigated by trimming per-row hooks/subscriptions, skipping `<RefCluster>` and CSS masks/`:has()` on bare rows, and keeping `CommitRow` memoized with stable prop identities.
- **[`useLayoutEffect` canvas paint runs synchronously before paint]** → `GraphLayer` already uses an O(log N + K) balanced interval tree (`graphPaintIndex.ts`), cached theme colors, and batched edge strokes (PR #672); painting ~70 rows takes <1–2 ms and avoids 1-frame stale-bitmap jitter.
- **[Standalone `CommitRow` / `NodeHoverCard` tests pass no hoisted props]** → Optional props with minimal store fallback (or a small helper hook) keep standalone callers working without losing coverage on `CommitRow.tsx` (100% baseline) and `RefCluster.tsx` (100% baseline).
- **[macOS WKWebView verification cannot be automated in jsdom/happy-dom]** → Unit/component tests verify overscan count, zero canvas dimension writes across full scroll, `useLayoutEffect` synchronous paint ordering, and bare-row branch cell optimization; manual live testing on macOS (`bun run tauri dev`) validates real WKWebView wheel scrolling.
