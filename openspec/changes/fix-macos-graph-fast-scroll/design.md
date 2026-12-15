# Design

## Context

See [proposal.md](proposal.md) for the root-cause analysis of issue #749 (macOS WKWebView fast-scroll blanking on the commit history graph).

Architectural constraints shaping this design:
- **Engine & IPC:** None touched. Graph layout stays in Rust (`src-tauri/src/git/graph/`); the frontend remains a pure canvas painter and virtualized row renderer. No IPC commands, Rust modules, Tauri plugins, or JS packages are added (`docs/tauri-plugin-decisions.md` unaffected).
- **Virtualization owner:** `@tanstack/react-virtual` owns history row virtualization (`docs/rules/architecture-rules-react.md` §2). Keep `useFlushSync: false` because `@tanstack/virtual-core`'s `maybeNotify` passes `sync = isScrolling` (`true`) during `_willUpdate` layout passes while scrolling, which triggers React 19 `flushSync` lifecycle warnings if enabled.
- **Zustand stores:** Existing `useRepo` and `useUi` stores only (no new store, no new slice, no store schema changes). Read-only selectors are hoisted from hot per-row leaves into `HistoryWorkspace`.
- **Size ceiling (`bun run sizes`, hard limit 400 lines):**
  - `HistoryWorkspace.tsx`: 346 lines → keep under ~375 by placing stable canvas-window math in a new pure module `src/features/graph/graphCanvasWindow.ts` and detached-worktree map construction in `src/features/graph/commit-row/useDetachedWorktrees.ts` (currently 45 lines).
  - `GraphLayer.tsx`: 389 lines → near the 400-line ceiling; keep edits minimal (`useEffect` → `useLayoutEffect`, net ~0 lines). No folder split needed.
  - `CommitRow.tsx`: 211 lines, `NodeHoverCard.tsx`: 207 lines, `HistoryRowItem.tsx`: 150 lines, `RefCluster.tsx`: 67 lines, `useAutoLoadHistory.ts`: 78 lines, `historyRowShared.ts`: 42 lines → all stay well below 400 lines.
- **Coverage ratchet (`scripts/coverage-baseline.json`):** `CommitRow.tsx` (100%), `RefCluster.tsx` (100%), `GraphLayer.tsx` (99.3%), `NodeHoverCard.tsx` (96%), and `HistoryWorkspace.tsx` (95.3%) have tight line-coverage floors. Avoid dead fallback branches and test every new branch directly.

## Goals / Non-Goals

**Goals:**
- Provide enough pre-rendered virtual row and canvas runway (`HISTORY_OVERSCAN_ROWS = 24`) to absorb macOS WKWebView asynchronous wheel-scroll bursts without blanking.
- Keep automatic history pagination timing independent of rendering overscan.
- Eliminate canvas backing-store reallocations during scroll across the entire history (including top and bottom overscan ramps).
- Keep the canvas bitmap and its container `top` offset synchronized in the same paint frame (`useLayoutEffect`).
- Reduce main-thread JS mount cost and WKWebView style/paint work for newly mounted `CommitRow` items during fast scroll while preserving live date localization and ref-pill stacking above column resize handles.

**Non-Goals:**
- Dynamic velocity-based overscan (see Decisions #1).
- Offscreen double-buffering or `requestAnimationFrame`-deferred canvas repaints (see Decisions #4).
- Switching row positioning from `top` to `transform: translate3d` (see Decisions #6).

## Decisions

### 1. Static overscan of `24` rows instead of velocity-adaptive overscan
- **Decision:** Raise `HISTORY_OVERSCAN_ROWS` in `HistoryWorkspace.tsx` from `8` to `24`.
- **Rationale:** At 34–40 px row height, 24 overscan rows yield 816–960 px of pre-rendered runway in both directions (~3× the current ~272 px), which covers typical macOS mouse-wheel momentum bursts before React's next commit lands. On a 10,000-commit repo with a 900 px viewport, mounted rows stay bounded at ~72–75 rows.
- **Alternatives rejected:** Velocity-adaptive overscan (e.g., 8 → 32 → 8) is still at `8` on the initial fast wheel burst (too late to stop the first white flash), changes `canvasHeight` mid-scroll (forcing backing-store reallocations), and requires extra scroll listeners/timers that violate the `@tanstack/react-virtual`-only virtualization rule.

### 2. Decouple `useAutoLoadHistory` pagination threshold from overscan
- **Decision:** Drive `useAutoLoadHistory` from the un-overscanned visible viewport reported by `@tanstack/virtual-core`:
  - `scrollViewportHeight = virtualizer.scrollRect?.height ?? rowHeight`
  - `visibleRange = virtualizer.range`
  - `lastVisibleRowIndex = visibleRange?.endIndex ?? -1`
  - `visibleRowCount = visibleRange ? visibleRange.endIndex - visibleRange.startIndex + 1 : 0`
  - Update `useAutoLoadHistory` inputs to consume `lastVisibleRowIndex`, `visibleRowCount`, and `scrollViewportHeight` so `autoLoadAheadRows = Math.max(AUTO_LOAD_AHEAD_ROWS, Math.ceil(scrollViewportHeight / rowHeight)) + AUTO_LOAD_RUNWAY_ROWS` (24 rows, keeping the pre-change trigger point of viewport + 3 × the old 8-row overscan so fast flings don't outrun the next page) and the "fits without scrolling" guard checks `visibleRowCount >= rowCount` rather than `mountedRowCount >= rowCount`.
- **Rationale:** Previously `useAutoLoadHistory` received `lastVirtualItem.index` (which includes `+overscan`) and overscanned `viewportHeight` (which includes `+2 * overscan`). Increasing overscan from 8 to 24 would have shifted prefetch ~48 rows earlier on a 10-row viewport and caused any truncated list shorter than `visible + overscan` to trip `mountedRowCount >= rowCount`. Verified in `@tanstack/virtual-core` that `virtualizer.range` is calculated before `rangeExtractor` applies `overscan`, so using `range` + `scrollRect.height` decouples pagination cleanly from overscan.

### 3. Pure stable canvas-window calculation (`src/features/graph/graphCanvasWindow.ts`)
- **Decision:** Add a pure helper `computeGraphCanvasWindow({ firstItemStart, lastItemEnd, scrollMargin, scrollViewportHeight, surfaceHeight, rowHeight, overscanRows }) -> { top, height }`:
  - `mountedTop = Math.max(0, firstItemStart - scrollMargin)`
  - `mountedEnd = Math.max(mountedTop + rowHeight, lastItemEnd - scrollMargin)`
  - `mountedHeight = mountedEnd - mountedTop`
  - `visibleRows = Math.max(1, Math.ceil(scrollViewportHeight / rowHeight))`
  - `targetHeight = Math.min(surfaceHeight, (visibleRows + 1 + 2 * overscanRows) * rowHeight)`
  - `height = Math.min(surfaceHeight, Math.max(rowHeight, mountedHeight, targetHeight))`
  - `top = Math.max(0, Math.min(mountedTop, surfaceHeight - height))`
- **Rationale:** Previously `viewportHeight` was `lastVirtualItem.end - firstVirtualItem.start`, which grew row-by-row from `visible + 8` at scrollTop 0 to `visible + 16` after scrolling 8 rows (and shrank symmetrically near the bottom), reallocating and clearing the canvas bitmap on every scroll tick near the edges. With `computeGraphCanvasWindow`, `height` stays constant from row 0 through row `N - 1` for any fixed viewport height, density, and history length, while still guaranteeing `[top, top + height]` covers `[mountedTop, mountedEnd]` and stays within `[0, surfaceHeight]`.
- **Canvas size safety:** Even on a 1440 px tall viewport at 40 px density and 24 overscan rows (`(36 + 1 + 48) * 40 = 3400` CSS px; 6800 device px at 2× DPR), the backing store stays well below WebKit's 16,384 px canvas dimension ceiling.

### 4. Paint `GraphLayer` in `useLayoutEffect` instead of `useEffect`
- **Decision:** Replace `useEffect` with `useLayoutEffect` for the canvas draw effect in `src/features/graph/GraphLayer.tsx`.
- **Rationale:** React updates the wrapper's `style={{ top: viewportTop, height: canvasHeight }}` synchronously during DOM commit. Running the canvas redraw in `useEffect` leaves a post-commit / post-paint window where WKWebView composites the old bitmap shifted to the new `viewportTop`. `useLayoutEffect` runs synchronously after DOM commit and before browser paint, keeping DOM position and canvas pixels locked to the same frame.
- **Alternatives rejected:**
  - *Offscreen canvas double-buffering:* `clearRect` and all stroke/node draws already execute in a single synchronous JS turn — the browser never paints a mid-redraw cleared canvas. An offscreen canvas adds a full-surface `drawImage` blit every scroll frame for zero benefit.
  - *`requestAnimationFrame` scheduling:* Defers painting even later than `useEffect`, guaranteeing at least 1 frame of stale canvas position after React moves `top`.

### 5. Hoist per-row store lookups, active locale, and skip bare-row ref-rail overhead
- **Decision:**
  1. Extend `formatDate(timestamp, options?, now?)` and `formatFullDate(timestamp, locale?)` in `src/features/graph/historyRowShared.ts` to accept an optional `locale?: SupportedLocale` forwarded to `getDateTimeFormatter(preset, locale)` (which already supports `locale` in `src/lib/i18n/format.ts`).
  2. Replace per-row `useTranslation("graph")` in `CommitRow.tsx` by reading `const locale = getActiveLocale()` inside `HistoryWorkspace.tsx` (which already subscribes to language changes via `useTranslation("graph")`) and threading `locale` through `HistoryRowItem` → `CommitRow` → `formatDate` / `formatFullDate`. Because `locale` is a primitive prop on `React.memo(CommitRow)`, switching UI language re-renders mounted rows immediately without mounting an i18next hook on every scroll row.
  3. Export `EMPTY_DETACHED_WORKTREES` (frozen empty array for stable `React.memo` identity) and a pure helper `buildDetachedWorktreesByOid(worktrees, summary, dirtyWorktrees): ReadonlyMap<string, DetachedWorktreeAt[]>` from `src/features/graph/commit-row/useDetachedWorktrees.ts` (reused by `useDetachedWorktreesAt`).
  4. In `HistoryWorkspace.tsx`, subscribe once to `worktrees`, `dirtyWorktrees`, `showCommitNodeIcons`, `identityColors`, and derive `detachedHeadOid` (from `headStateOf(summary)`) and memoized `detachedWorktreesByOid`. Pass `showCommitNodeIcons`, `identityColors`, `isDetachedHead`, and `detachedWorktrees` down via `HistoryRowItem` → `CommitRow` → `NodeHoverCard` / `RefCluster` (with optional props preserving standalone callers/tests).
  5. In `CommitRow.tsx`, distinguish omitted standalone props from explicitly empty hoisted values before skipping `RefCluster`:
     `hasHoistedRefMeta = detachedWorktrees !== undefined && isDetachedHead !== undefined`
     `hasRefs = !hasHoistedRefMeta || commit.refs.length > 0 || detachedWorktrees.length > 0 || isDetachedHead`.
     `HistoryWorkspace` always passes explicit `detachedWorktrees` and `isDetachedHead`, so bare rows (90%+ of commits) take the fast path (`!hasRefs`):
     - Omit `<RefCluster />` completely (zero child hooks/elements mounted).
     - Render the Branch / Tag cell (when `visibility.branchTag` is true) as a plain width-sized `<div data-testid="commit-branch-cell" className="shrink-0" style={{ width: cssWidths.branchTag }} />` without `[mask-image:linear-gradient(...)]` or the 6 `has-[>*]:group-hover/branch:...` (`:has()`) CSS selectors.
     Standalone callers/tests omitting those optional props evaluate `hasRefs = true` conservatively so `<RefCluster />` mounts and runs its store fallback without adding store subscriptions to `CommitRow`.

### 6. Scope CSS containment strictly to bare rows to preserve ref-pill stacking
- **Decision:** Apply `[contain:layout_style_paint]` to `CommitRow`'s outer `div` **only when `!hasRefs`**. Omit layout and paint containment on ref-bearing rows (`hasRefs === true`).
- **Rationale:**
  - `ColumnHandle` (`src/features/graph/ColumnHandle.tsx:58`) is a sibling of `CommitRow` at `z-20`, while a ref-bearing row's Branch / Tag cell relies on `hover:z-30 focus-within:z-30` to paint and receive pointer events above `ColumnHandle`.
  - Both `contain: layout` and `contain: paint` create a stacking context on the row (`z-index: auto` = 0, below `z-20`), which would trap `z-30` expanded pills under `ColumnHandle` and clip long ref clusters at the row box.
  - Bare rows (`!hasRefs`, >90% of commits) have no ref pills, no `z-30` hover expansion, inset `focusRing` (`src/lib/ui.ts`), and portaled `NodeHoverCard` (`.gp-root`), so `[contain:layout_style_paint]` isolates them safely without any stacking or clipping regression on ref-bearing rows.
- **Alternatives rejected:**
  - `contain: layout style paint` unconditionally on all rows: traps `z-30` expanded pills below `z-20` `ColumnHandle` and risks clipping long ref clusters.
  - `content-visibility: auto`: fights TanStack Virtual and causes blank paint flashes in WebKit as rows enter the viewport.
  - `transform: translate3d(0, top, 0)` + `will-change: transform` on every row: creates a stacking context (same `z-20` collision), promotes ~70 rows into separate GPU layers in WKWebView, and breaks existing `style.top` assertions (`HistoryWorkspace.test.tsx`).

## Risks / Trade-offs

- **[Higher mounted row count (~72 rows vs ~26 rows on tall viewports)]** → Mitigated by hoisting per-row subscriptions/locale, skipping `<RefCluster>` and CSS masks/`:has()` on bare rows, applying `[contain:layout_style_paint]` on bare rows, and keeping `CommitRow` memoized with stable prop identities.
- **[`useLayoutEffect` canvas paint runs synchronously before paint]** → `GraphLayer` already uses an O(log N + K) balanced interval tree (`graphPaintIndex.ts`), cached theme colors, and batched edge strokes (PR #672); painting ~70 rows takes <1–2 ms and avoids 1-frame stale-bitmap jitter.
- **[Standalone `CommitRow` / `NodeHoverCard` tests pass no hoisted props]** → Optional props with clean store/locale fallbacks keep standalone callers working while keeping coverage at or above baseline (`CommitRow.tsx` 100%, `RefCluster.tsx` 100%, `historyRowShared.ts`, `useAutoLoadHistory.ts`).
- **[macOS WKWebView verification cannot be automated in jsdom/happy-dom]** → Unit/component tests verify overscan count, overscan-independent pagination boundaries, zero canvas dimension writes across full scroll, `useLayoutEffect` synchronous paint ordering, bare vs. ref-bearing containment, and live language switching; manual live testing on macOS (`bun run tauri dev`) validates real WKWebView wheel scrolling, long/multiple expanded ref pills over `ColumnHandle`, keyboard focus, and branch dragging across column boundaries.
