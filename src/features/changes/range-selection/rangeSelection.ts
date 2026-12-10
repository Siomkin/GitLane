// Pure helpers for the range-selection inspector (issue #692). No React, no
// IPC — the container wires state and fetches; this file maps the selection and
// the loaded graph into the render-ready header values, so the logic stays
// testable in isolation. The merged counterpart is `mergedSelection.ts`.

import type { CommitNode, RepoGraph } from "@/lib/api";
import { rangeEndpoints } from "@/store/selection";

/** One range endpoint as the header renders it. */
export interface RangeEndpointRow {
  id: string;
  shortId: string;
  summary: string;
}

export interface RangeDisplay {
  /** True when the display direction is flipped (the newest pick on the left,
   *  diffing new → old). Mirrors the store's `rangeSwapped`, derived here from
   *  the route's diff endpoints so the header cannot disagree with the diffs. */
  swapped: boolean;
  /** Header endpoints in display order — left is the diff's source side. Null
   *  when the loaded graph couldn't resolve the picks (e.g. they were trimmed
   *  out of the window); the header then falls back to the raw hashes. */
  left: RangeEndpointRow | null;
  right: RangeEndpointRow | null;
}

const rowOf = (commit: CommitNode): RangeEndpointRow => ({
  id: commit.id,
  shortId: commit.shortId,
  summary: commit.summary,
});

/** Header endpoints for the current display direction. `base`/`head` are the
 * route's diff endpoints; the resolved range's own endpoints are picks, so
 * matching against them recovers the flip state (a swap exchanges the route's
 * base and head, and with it the displayed order). */
export function rangeDisplay(
  graph: RepoGraph | null,
  ids: string[],
  base: string,
  head: string,
): RangeDisplay {
  const range = rangeEndpoints(graph, ids);
  const swapped = !!range && base === range.head && head === range.base;
  const oldest = range ? rowOf(range.oldest) : null;
  const newest = range ? rowOf(range.newest) : null;
  return { swapped, left: swapped ? newest : oldest, right: swapped ? oldest : newest };
}

/** The disclosure counts behind "— N commits (M not selected)": the range spans
 *  every commit between the endpoints whether picked or not (`spanned` is
 *  compare_refs' ahead count — head's commits base can't reach), and the header
 *  says how many of those the user never selected. */
export function rangeDisclosure(
  spanned: number,
  selected: number,
): { count: number; extra: number } {
  return { count: Math.max(spanned, 0), extra: Math.max(spanned - selected, 0) };
}
