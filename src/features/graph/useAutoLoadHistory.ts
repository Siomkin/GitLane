import { useEffect } from "react";

// GL-23: minimum rows ahead of the trailing load-more row at which a near-bottom
// scroll starts paging in older history. The live threshold derives one visible
// viewport's worth of rows plus a fixed runway (see `autoLoadAheadRows`) so the prefetch lead tracks
// density and viewport height instead of a fixed compact-density guess; this
// floor only covers the not-yet-measured first window.
const AUTO_LOAD_AHEAD_ROWS = 8;
// Extra rows of lead beyond one viewport so a macOS momentum fling doesn't reach
// the trailing row before the next page lands (matches the pre-#749 trigger
// point: viewport + 3 × the old 8-row overscan).
const AUTO_LOAD_RUNWAY_ROWS = 24;

interface UseAutoLoadHistoryArgs {
  truncated: boolean | undefined;
  filtering: boolean;
  lastVisibleRowIndex: number;
  visibleRowCount: number;
  rowCount: number;
  scrollViewportHeight: number;
  rowHeight: number;
  loadMoreHistory: () => unknown;
}

// GL-23: page in older history automatically as the trailing load-more row
// scrolls toward the fold, so exploring a >2,000-commit repo no longer needs a
// click every page. `loadMoreHistory()` owns every real guard (truncated /
// loading / loadingMoreHistory / repo-switch generation) and sets
// `loadingMoreHistory` synchronously before its first await, so re-running this
// effect on each near-bottom render dispatches at most one in-flight request —
// the manual LoadMoreRow shares the same action and stays the accessible
// fallback. Keying the effect on the last visible row index (a primitive,
// decoupled from rendering overscan) keeps it idle until the visible fold moves.
//
// Deliberately inert while a search/kind filter is active: matches are
// scattered through the dimmed full DAG, so silently appending another 2,000
// rows below the viewport would be a confusing jump with no visible payoff.
// The manual row remains the explicit way to extend a filtered window.
export function useAutoLoadHistory({
  truncated,
  filtering,
  lastVisibleRowIndex,
  visibleRowCount,
  rowCount,
  scrollViewportHeight,
  rowHeight,
  loadMoreHistory,
}: UseAutoLoadHistoryArgs) {
  // Prefetch one visible viewport plus a fixed runway ahead of the trailing
  // boundary, derived from the live scroll viewport height so raising rendering
  // overscan never moves the trigger. The floor covers the first render before
  // the scroll viewport is measured (scrollViewportHeight starts at one row).
  const autoLoadAheadRows =
    Math.max(AUTO_LOAD_AHEAD_ROWS, Math.ceil(scrollViewportHeight / rowHeight)) +
    AUTO_LOAD_RUNWAY_ROWS;
  useEffect(() => {
    if (!truncated || filtering) return;
    // Every row already fits inside the visible viewport without scrolling —
    // there's no "end" to scroll toward. Leave paging to the visible manual
    // LoadMoreRow. (Real truncation only happens at ≥2,000 commits, which never
    // fits a viewport, so this just keeps tiny synthetic windows from auto-paging
    // on mount.)
    if (visibleRowCount >= rowCount || rowCount <= autoLoadAheadRows) return;
    if (lastVisibleRowIndex < rowCount - 1 - autoLoadAheadRows) return;
    // A failed page clears `loadingMoreHistory` but leaves these deps unchanged,
    // so the effect deliberately does NOT auto-retry from the same spot — that
    // would hammer a failing backend in a tight loop. Recovery is the error toast
    // raised by loadMoreHistory plus the still-visible manual LoadMoreRow (or any
    // further scroll, which changes lastVisibleRowIndex). `loadingMoreHistory`
    // is kept out of the deps for the same reason.
    void loadMoreHistory();
  }, [
    truncated,
    filtering,
    lastVisibleRowIndex,
    visibleRowCount,
    rowCount,
    autoLoadAheadRows,
    loadMoreHistory,
  ]);
}
