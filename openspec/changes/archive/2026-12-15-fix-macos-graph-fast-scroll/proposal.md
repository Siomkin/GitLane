# Proposal

- **Jira key:** None (tracked via GitHub issue #749).
- **Processes touched:** Frontend only (`src/features/graph/`). No Rust, IPC, Tauri plugin, or backend changes.
- **Spec path:** `openspec/specs/graph/scroll-rendering/` (new capability).

## Why

On macOS (WKWebView), fast mouse-wheel scrolling through the commit history graph causes the graph area to flash blank/white until scrolling pauses, with both swimlanes and commit text rows appearing late (Windows WebView2 is unaffected).

Three compounding factors in the current frontend pipeline cause this:
1. `HISTORY_OVERSCAN_ROWS` is only `8` rows (~224–288 px), which WKWebView's asynchronous compositor scroll and macOS wheel acceleration routinely outrun in a single burst, exposing empty scroll surface before React commits newly mounted rows.
2. `GraphLayer` repositions its wrapper (`top: viewportTop`) during React commit but repaints the `<canvas>` inside `useEffect` (post-paint), causing a 1-frame stale-bitmap/blank desync on every scroll jump; meanwhile `viewportHeight` changes row-by-row near the top and bottom of history (as overscan ramps from `visible + N` to `visible + 2N`), triggering full backing-store reallocations and bitmap clears.
3. Newly mounted `CommitRow` instances pay avoidable per-row mount cost (a per-row `useTranslation("graph")` subscription solely to trigger date re-formatting on language changes, redundant per-row Zustand subscriptions in `CommitRow`, `NodeHoverCard`, and `RefCluster` including a `worktrees.filter().map()` + `JSON.stringify`/`JSON.parse` scan per row, and unconditional CSS `mask-image` / `:has()` rules on empty branch cells).

## What Changes

- Raise the commit history virtualizer's overscan buffer (`HISTORY_OVERSCAN_ROWS` in `HistoryWorkspace.tsx`) from `8` to `24` rows so WKWebView's asynchronous compositor scroll stays within pre-rendered rows and canvas coverage during fast wheel bursts while keeping DOM size bounded on large histories.
- Decouple `useAutoLoadHistory` pagination thresholds from rendering overscan by driving it from the un-overscanned visible viewport range (`virtualizer.range`) and viewport height (`virtualizer.scrollRect?.height`), so raising overscan does not trigger premature history page loads.
- Compute a stable bounded canvas window (`canvasTop`, `canvasHeight`) in a pure helper (following the pattern of `src/features/graph/graphPaintIndex.ts`) so `GraphLayer` covers the mounted virtual window without reallocating its backing store while scrolling through the top/bottom overscan ramps.
- Repaint `GraphLayer` inside `useLayoutEffect` instead of `useEffect` so the canvas bitmap always updates in the same frame as its `top` position.
- Trim per-row mount and style cost in `CommitRow`, `NodeHoverCard`, and `RefCluster`: hoist the active locale (from `HistoryWorkspace`, which already subscribes via `useTranslation("graph")`) and pass it to `formatDate` / `formatFullDate` so live language switching keeps working without per-row `useTranslation` hooks; hoist shared store reads (`showCommitNodeIcons`, `identityColors`, detached worktrees map, detached HEAD oid) to `HistoryWorkspace` with optional props for standalone callers/tests; skip mounting `RefCluster` and CSS `mask-image` / `:has()` selectors on bare commit rows with no refs/worktrees/detached HEAD; and apply CSS containment (`contain: layout style paint`) only to bare commit rows so ref-bearing rows preserve stacking above `z-20` column resize handles and full overflow for expanded pills.

## Capabilities

### New Capabilities
- `graph/scroll-rendering`: Virtualized commit history scroll buffering, overscan-independent auto-pagination timing, frame-synchronized swimlane canvas painting, stable backing-store sizing across the full scroll range, and isolated low-overhead row mounting with preserved ref-rail stacking and live date localization.

### Modified Capabilities
<!-- None — existing graph/layout, graph/columns, and graph/drag-feedback requirements stay intact. -->

## Non-goals

- Rewriting virtualization off `@tanstack/react-virtual` or adding custom scroll/wheel/velocity listeners or dynamic overscan timers.
- Adding offscreen double-buffered canvas blitting or `requestAnimationFrame`-deferred canvas painting (canvas `clearRect` + stroke/node drawing is already synchronous in one JS turn; deferring into `rAF` worsens lag).
- Moving graph layout or row placement between Rust and JS (layout remains in Rust per `docs/rules/architecture-rules-react.md`).
- Turning `useFlushSync` back on (TanStack Virtual's `maybeNotify` calls `onChange(true)` during layout updates while scrolling, which triggers React 19 `flushSync` lifecycle warnings).
- Changing `CommitRow` / `WipRow` / `StashRow` visual appearance, column layout behavior, hover-card behavior, or branch drag-and-drop semantics.

## Secrets, Auth & IPC Risk

None. This change touches only client-side graph scroll rendering and component props in `src/features/graph/`. No Tauri IPC commands, credentials, provider tokens, keychain calls, or store persistence paths are added or modified.

## Existing Patterns to Reuse

- Pure viewport/window math + unit tests: follow `src/features/graph/graphPaintIndex.ts` + `graphPaintIndex.test.ts` for the new pure `graphCanvasWindow.ts` helper.
- Container-hoisted derived lookups passed to memoized rows: follow `selectedSet` and `columnLayout` in `src/features/graph/HistoryWorkspace.tsx` → `HistoryRowItem.tsx` → `CommitRow.tsx`.
- Locale-aware date formatting: reuse `getDateTimeFormatter(preset, locale)` in `src/lib/i18n/format.ts`.

## Impact

- **Frontend modules:** `src/features/graph/HistoryWorkspace.tsx`, `src/features/graph/GraphLayer.tsx`, `src/features/graph/HistoryRowItem.tsx`, `src/features/graph/historyRowShared.ts`, `src/features/graph/useAutoLoadHistory.ts`, `src/features/graph/commit-row/CommitRow.tsx`, `src/features/graph/commit-row/NodeHoverCard.tsx`, `src/features/graph/commit-row/RefCluster.tsx`, `src/features/graph/commit-row/useDetachedWorktrees.ts`, plus a new pure helper `src/features/graph/graphCanvasWindow.ts`.
- **Tests:** Updates to `HistoryWorkspace.test.tsx`, `GraphLayer.test.tsx`, `CommitRow.test.tsx`, `historyRowShared.test.ts`, plus new unit tests for `graphCanvasWindow.ts` and detached-worktree indexing.
- **Dependencies / APIs:** None.
