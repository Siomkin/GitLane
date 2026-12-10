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
  /** Diff base: the oldest pick's first parent when newest descends from oldest,
   *  so the oldest selected commit's own change is part of the range. Falls back
   *  to the oldest pick itself for a root commit or unrelated parallel picks. */
  base: string;
  /** Diff head: the newest pick. */
  head: string;
  /** The oldest / newest picked commits — the endpoints the header labels,
   *  which are picks, not diff endpoints (the base may be a parent). */
  oldest: CommitNode;
  newest: CommitNode;
}

/** Bounded graph traversal over `edgesOf`, visiting each reachable node once. */
function walkReachable(
  seeds: Iterable<string>,
  edgesOf: (id: string) => readonly string[] | undefined,
): Set<string> {
  const seen = new Set<string>();
  const stack: string[] = [];
  for (const id of seeds) {
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(id);
  }
  while (stack.length > 0) {
    const id = stack.pop()!;
    const next = edgesOf(id);
    if (!next) continue;
    for (const neighbor of next) {
      if (seen.has(neighbor)) continue;
      seen.add(neighbor);
      stack.push(neighbor);
    }
  }
  return seen;
}

/**
 * Resolve the picked commits into range endpoints, oldest first. Direction
 * follows **ancestry** — the pick every other pick descends from is the oldest
 * — so it is independent of click order and of commit timestamps (which can run
 * backwards after a rebase). Runs in O(N + E) over the loaded graph window so
 * large Shift-selections (e.g. 2,000 commits) stay instantaneous during render.
 *
 * Picks with no ancestry relationship within the loaded window (parallel lanes,
 * or a span wider than the window) fall back to commit timestamp, then graph
 * row order — the same ladder the backend's `ordered_commits` uses for
 * unrelated picks. A wrong guess is one swap click away; nothing else depends
 * on it.
 *
 * Returns null when the pick can't describe a range at all: no graph, fewer
 * than two picks found in the window, or a single pick after dropping stash
 * nodes / trimmed commits.
 */
export function rangeEndpoints(graph: RepoGraph | null, ids: string[]): RangeEndpoints | null {
  if (!graph || ids.length < 2) return null;
  const byId = new Map(realCommits(graph).map((commit) => [commit.id, commit]));
  const pickIds = new Set<string>();
  const picks: CommitNode[] = [];
  for (const id of ids) {
    if (pickIds.has(id)) continue;
    const commit = byId.get(id);
    if (!commit) continue;
    pickIds.add(id);
    picks.push(commit);
  }
  if (picks.length < 2) return null;

  // Build reverse adjacency (parent → children within the loaded window) once
  // so finding and verifying both ancestry extremes stays O(N + E).
  const childrenOf = new Map<string, string[]>();
  for (const commit of byId.values()) {
    for (const parent of commit.parents) {
      if (!byId.has(parent)) continue;
      const list = childrenOf.get(parent);
      if (list) list.push(commit.id);
      else childrenOf.set(parent, [commit.id]);
    }
  }

  // A pick reached as a proper ancestor of another pick cannot be `newest`; a
  // pick reached as a proper descendant of another pick cannot be `oldest`. In
  // a finite DAG, a unique maximal and unique minimal pick are the only
  // possible ancestry extremes — verified in one bounded walk per extreme.
  const properAncestors = walkReachable(
    picks.flatMap((pick) => pick.parents),
    (id) => byId.get(id)?.parents,
  );
  const maximal = picks.filter((pick) => !properAncestors.has(pick.id));

  const properDescendants = walkReachable(
    picks.flatMap((pick) => childrenOf.get(pick.id) ?? []),
    (id) => childrenOf.get(id),
  );
  const minimal = picks.filter((pick) => !properDescendants.has(pick.id));

  let oldest: CommitNode | null = null;
  let newest: CommitNode | null = null;
  if (maximal.length === 1 && minimal.length === 1) {
    const candNewest = maximal[0];
    const candOldest = minimal[0];
    const reachedFromNewest = walkReachable([candNewest.id], (id) => byId.get(id)?.parents);
    const reachingOldest = walkReachable([candOldest.id], (id) => childrenOf.get(id));
    if (
      picks.every((pick) => reachedFromNewest.has(pick.id)) &&
      picks.every((pick) => reachingOldest.has(pick.id))
    ) {
      newest = candNewest;
      oldest = candOldest;
    }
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
