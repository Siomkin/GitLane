// Range endpoints for a two-commit selection (issue #692). Pure: no Zustand,
// no IPC — the route derivation and the range inspector both read this so the
// diff direction and the header labels cannot disagree.
//
// The range view shows `git diff <older> <newer>` (issue #889): the older pick is
// the baseline, so its own change is left out, and every commit after it counts,
// selected or not (the same semantics as the right-click "Compare with…"). That
// differs from the merged ("union") selection diff (GL-69), which replays only
// the picked commits' own changes.

import type { CommitNode, RepoGraph } from "@/lib/api";
import { realCommits } from "./graphRows";

export interface RangeEndpoints {
  /** Diff base: the oldest pick. */
  base: string;
  /** Diff head: the newest pick. */
  head: string;
  /** The oldest / newest picked commits — the endpoints the header labels. */
  oldest: CommitNode;
  newest: CommitNode;
}

/** Whether `ancestor` is reachable from `commit` through parent links in the
 *  loaded graph. Visits each commit at most once. */
function descendsFrom(
  commit: CommitNode,
  ancestor: CommitNode,
  byId: ReadonlyMap<string, CommitNode>,
): boolean {
  const seen = new Set<string>();
  const stack = [...commit.parents];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (id === ancestor.id) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(byId.get(id)?.parents ?? []));
  }
  return false;
}

/**
 * Resolve two picked commits into range endpoints, oldest first. Direction
 * follows **ancestry**, so it is independent of click order and of commit
 * timestamps (which can run backwards after a rebase).
 *
 * Picks with no ancestry relationship within the loaded window (parallel lanes,
 * or a span wider than the window) fall back to commit timestamp, then graph
 * row order — the same ladder the backend's `ordered_commits` uses for
 * unrelated picks. A wrong guess is one swap click away; nothing else depends
 * on it.
 *
 * Returns null unless there are exactly two picks, both real commits in the
 * loaded graph. This is the one rule for when a selection can be a range: the
 * route and the Range/Merged switch both read it (issue #881).
 */
export function rangeEndpoints(graph: RepoGraph | null, ids: string[]): RangeEndpoints | null {
  if (!graph || ids.length !== 2) return null;
  const commits = realCommits(graph);
  // Rows are newest-first, so the filtered pair is [upper row, lower row].
  const picks = commits.filter((commit) => ids.includes(commit.id));
  if (picks.length !== 2) return null;
  const [upper, lower] = picks;

  const byId = new Map(commits.map((commit) => [commit.id, commit]));
  const upperIsNewest = descendsFrom(upper, lower, byId);
  const byAncestry = upperIsNewest || descendsFrom(lower, upper, byId);
  const [newest, oldest] = (byAncestry ? upperIsNewest : upper.timestamp >= lower.timestamp)
    ? [upper, lower]
    : [lower, upper];

  return { oldest, newest, base: oldest.id, head: newest.id };
}
