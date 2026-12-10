// Range endpoints for a multi-commit selection (issue #692). Pure: no Zustand,
// no IPC — the route derivation and the range inspector both read this so the
// diff direction and the header labels cannot disagree.
//
// The range view shows the **accumulated** diff between the picked endpoints —
// every commit between them contributes, selected or not (the same semantics as
// the right-click "Compare with…"). That differs from the merged ("union")
// selection diff (GL-69), which replays only the picked commits' own changes.

import type { CommitNode, RepoGraph } from "@/lib/api";
import { realCommits } from "./graphRows";

export interface RangeEndpoints {
  /** Diff base: the oldest pick's first parent, so the oldest selected commit's
   *  own change is part of the range — exactly what "Compare with…" diffs. The
   *  pick itself when it is a root commit (no parent to diff from; its own
   *  change then falls outside the range). */
  base: string;
  /** Diff head: the newest pick. */
  head: string;
  /** The oldest / newest picked commits — the endpoints the header labels,
   *  which are picks, not diff endpoints (the base may be a parent). */
  oldest: CommitNode;
  newest: CommitNode;
}

/** Walk `from`'s parents (all of them — merges included) within the loaded
 * graph window looking for `targetId`. Bounded by the window: a chain that
 * leaves it simply doesn't reach. */
function reaches(from: CommitNode, targetId: string, byId: Map<string, CommitNode>): boolean {
  const seen = new Set<string>([from.id]);
  const stack = [...from.parents];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (id === targetId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    const parent = byId.get(id);
    if (parent) stack.push(...parent.parents);
  }
  return false;
}

/**
 * Resolve the picked commits into range endpoints, oldest first. Direction
 * follows **ancestry** — the pick every other pick descends from is the oldest
 * — so it is independent of click order and of commit timestamps (which can run
 * backwards after a rebase). Picks with no ancestry relationship within the
 * loaded window (parallel lanes, or a span wider than the window) fall back to
 * commit timestamp, then graph row order — the same ladder the backend's
 * `ordered_commits` uses for unrelated picks. A wrong guess is one swap click
 * away; nothing else depends on it.
 *
 * Returns null when the pick can't describe a range at all: no graph, fewer
 * than two picks found in the window, or a single pick after dropping stash
 * nodes / trimmed commits.
 */
export function rangeEndpoints(graph: RepoGraph | null, ids: string[]): RangeEndpoints | null {
  if (!graph || ids.length < 2) return null;
  const byId = new Map(realCommits(graph).map((commit) => [commit.id, commit]));
  const picks = ids.map((id) => byId.get(id)).filter((c): c is CommitNode => !!c);
  if (picks.length < 2) return null;

  // Oldest: the pick the others descend from. Newest: the pick that descends
  // from the others. Two picks resolve pairwise; three or more only when one
  // pick really is both extremes (an ancestry line through the whole pick).
  let oldest: CommitNode | null = null;
  let newest: CommitNode | null = null;
  for (const candidate of picks) {
    const others = picks.filter((pick) => pick.id !== candidate.id);
    if (others.every((pick) => reaches(pick, candidate.id, byId))) oldest ??= candidate;
    if (others.every((pick) => reaches(candidate, pick.id, byId))) newest ??= candidate;
  }
  const byAncestry = oldest !== null && newest !== null;
  if (!byAncestry) {
    // Fall back to timestamp, then graph position (rows are newest-first, so
    // the later row is the older commit).
    const rowOf = new Map(graph.commits.map((commit, index) => [commit.id, index]));
    const sorted = [...picks].sort(
      (a, b) =>
        a.timestamp - b.timestamp || (rowOf.get(b.id) ?? 0) - (rowOf.get(a.id) ?? 0),
    );
    oldest = sorted[0];
    newest = sorted[sorted.length - 1];
  }

  return {
    oldest: oldest!,
    newest: newest!,
    // Step back to oldest's first parent only when newest descends from oldest
    // (inclusive range `oldest^..newest`). For unrelated commits on parallel
    // branches, stepping back to oldest's parent would drop oldest from the
    // diff entirely — compare the two trees directly (`oldest..newest`) instead.
    base: byAncestry ? (oldest!.parents[0] ?? oldest!.id) : oldest!.id,
    head: newest!.id,
  };
}
