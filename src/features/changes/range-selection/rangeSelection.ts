// Pure helpers for the range-selection inspector (issue #692). No React, no
// IPC — the container wires state and fetches; this file maps the selection and
// the loaded graph into the render-ready header values, so the logic stays
// testable in isolation. The merged counterpart is `mergedSelection.ts`.

import type { CommitNode, RepoGraph } from "@/lib/api";
import { rangeEndpoints } from "@/store/selection";
// Deep imports: the merged-selection index leads back here (import cycle).
import {
  mergedCommitRows,
  type SelectionCommitRow,
} from "@/features/changes/merged-selection/mergedSelection";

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

/** Collect every commit id reachable from `startId` through parent links in
 *  `byId` (including `startId` and any direct parent ids at the window edge). */
function ancestorsOf(startId: string, byId: Map<string, CommitNode>): Set<string> {
  const seen = new Set<string>([startId]);
  const stack = [startId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const node = byId.get(id);
    if (!node) continue;
    for (const parent of node.parents) {
      if (seen.has(parent)) continue;
      seen.add(parent);
      stack.push(parent);
    }
  }
  return seen;
}

/** The symmetric commit set between `base` and `head` —
 *  `(ancestors(head) \ ancestors(base)) ∪ (ancestors(base) \ ancestors(head))`,
 *  whose exact cardinality is `compare_refs`'s `ahead + behind`. Symmetric in
 *  `(base, head)`, so swapping direction keeps it. */
function commitsInRange(graph: RepoGraph, base: string, head: string): string[] {
  const byId = new Map(graph.commits.filter((c) => !c.stash).map((commit) => [commit.id, commit]));
  const baseAnc = ancestorsOf(base, byId);
  const headAnc = ancestorsOf(head, byId);
  return [
    ...[...headAnc].filter((id) => !baseAnc.has(id)),
    ...[...baseAnc].filter((id) => !headAnc.has(id)),
  ];
}

/** Every commit in the range that the loaded graph holds, newest first — the
 *  unpicked ones too, so the diff never includes a commit the user can't see.
 *  Can be shorter than `compare_refs`'s count when the window is truncated. */
export function rangeCommitRows(
  graph: RepoGraph | null,
  base: string,
  head: string,
): SelectionCommitRow[] {
  return graph ? mergedCommitRows(graph, commitsInRange(graph, base, head)) : [];
}

/** Count how many unique selected commits belong to the range's commit set.
 *
 *  Subtracting `selectedCommits.length` blindly undercounts unselected commits
 *  whenever a selected commit sits outside that set (e.g. a selected root
 *  commit that acts as `base`). */
export function selectedCommitsInRange(
  graph: RepoGraph | null,
  ids: string[],
  base: string,
  head: string,
): number {
  const unique = new Set(ids);
  if (!graph) return unique.size;
  return commitsInRange(graph, base, head).filter((id) => unique.has(id)).length;
}

/** The disclosure counts behind "— N commits (M not selected)": `spanned` is
 *  the total commits in the compared range (`compare_refs`'s `ahead + behind`),
 *  and `selectedInRange` is how many of the user's picks fall inside that
 *  counted set so unselected intermediate commits are never hidden. */
export function rangeDisclosure(
  spanned: number,
  selectedInRange: number,
): { count: number; extra: number } {
  return { count: Math.max(spanned, 0), extra: Math.max(spanned - selectedInRange, 0) };
}
