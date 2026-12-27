// Per-PR cache maintenance for the pulls store (GL-161 split out of pulls.ts):
// the cache-generation bump that invalidates in-flight loads, and the staleness
// rules that evict a PR's resources when a list refresh shows its summary
// changed. Pure — no Zustand, no IPC; the store passes its state in
// (PullsState structurally satisfies `PrCacheSlice`). The resource record and
// its eviction mechanics live in `pullsResource` (GL-364); this module owns the
// *policy* — which PRs are stale.

import type { PrStack } from "@/lib/api";
import { PR_STATE, type PrSummary } from "@/lib/prs";
import {
  evictPrResources,
  omitMany,
  PR_RESOURCE_KINDS,
  type PrResources,
} from "./pullsResource";

/** The cache fields of `PullsState` these rules read/write — a structural
 * subset so this module never imports the store. */
export interface PrCacheSlice {
  pullRequests: PrSummary[];
  prStacks: Record<number, PrStack>;
  prResources: PrResources;
  prResourceVersion: Record<number, number>;
}

// Increment the cache generation for each PR, so any load that captured the old
// value discards its write (same reference when nothing changes).
export function bumpResourceVersions(
  versions: Record<number, number>,
  nums: number[],
): Record<number, number> {
  if (nums.length === 0) return versions;
  const next = { ...versions };
  for (const n of nums) next[n] = (next[n] ?? 0) + 1;
  return next;
}

// Every PR number the store currently knows about — cached, in-flight (the
// per-PR request slots, GL-166), or in the (previous) list. Used to invalidate
// in-flight loads on a forced refresh. Iterating every kind deliberately
// includes the commits maps (the old hand-written union omitted them) — wider
// candidacy only ever bumps more versions, which is strictly safer for an
// in-flight commits load.
export function knownPrNums(s: PrCacheSlice): number[] {
  return [
    ...new Set<number>(
      [
        ...PR_RESOURCE_KINDS.flatMap((kind) => [
          ...Object.keys(s.prResources[kind].data),
          ...Object.keys(s.prResources[kind].slots),
        ]),
        ...Object.keys(s.prResourceVersion),
        ...s.pullRequests.map((p) => String(p.num)),
      ].map(Number),
    ),
  ];
}

// A cached detail is stale if its PR vanished from the refreshed list or any
// summary-level field changed: state/rawState/draft (header Open/Merge controls
// and the raw label of an unrecognised state), title/
// base/branch (header), headOid or additions/deletions/changedFiles (new commits
// pushed — the Diff/Commits tabs would otherwise stay stale), or a definitive
// mergeable verdict (a base advance flipping Merge↔Conflicts). `cached` is the
// cached detail (`PrDetail`) or the previous list summary — both carry every
// compared field.
export function detailMatchesSummary(cached: PrSummary, summary: PrSummary): boolean {
  // Mergeability is compared only when the list reports a definitive verdict —
  // `gh pr list` returns "UNKNOWN" (or "") until GitHub computes it, so an
  // indefinite value is ignored to avoid dropping the cached detail every refresh.
  const mergeableChanged =
    (summary.mergeable === "MERGEABLE" || summary.mergeable === "CONFLICTING") &&
    summary.mergeable !== cached.mergeable;
  // GitLab, Bitbucket and Gitea lists omit diff stats, which arrive as 0.
  const statsChanged =
    summary.changedFiles !== 0 &&
    (cached.add !== summary.add ||
      cached.del !== summary.del ||
      cached.changedFiles !== summary.changedFiles);
  // Prefix match: a head may be abbreviated, or "" when unknown. Open PRs only: once
  // merged, Gitea's detail follows the source branch while its list keeps the PR head.
  const headChanged =
    summary.state === PR_STATE.Open &&
    !cached.headOid.startsWith(summary.headOid) &&
    !summary.headOid.startsWith(cached.headOid);
  return (
    cached.state === summary.state &&
    cached.rawState === summary.rawState &&
    cached.draft === summary.draft &&
    cached.title === summary.title &&
    cached.base === summary.base &&
    cached.branch === summary.branch &&
    !statsChanged &&
    !headChanged &&
    !mergeableChanged
  );
}

/** Whether the list reports newer activity than the cached detail: a review or a
 * comment, which `detailMatchesSummary` can't see. Such a PR is reloaded in place
 * rather than evicted, so the open panel keeps its content meanwhile. A missing
 * timestamp parses to NaN and compares false. */
export function detailBehindList(s: PrCacheSlice, num: number): boolean {
  const cached = s.prResources.detail.data[num];
  const listed = s.pullRequests.find((p) => p.num === num);
  if (!cached || !listed) return false;
  return Date.parse(cached.updatedAt) < Date.parse(listed.updatedAt);
}

// On a non-force list refresh, evict every per-PR resource (detail, diff,
// checks, threads, commit markers, and their errors) for PRs that left the list
// or whose summary changed, so the prsFetchedAt-keyed tab effects refetch fresh
// data instead of showing a stale detail/diff/checks. Returns the cache fields
// to merge into the store (empty when nothing is stale, preserving references).
export function pruneStalePrCaches(s: PrCacheSlice, summaries: PrSummary[]): Partial<PrCacheSlice> {
  const byNum = new Map(summaries.map((p) => [p.num, p]));
  const prevByNum = new Map(s.pullRequests.map((p) => [p.num, p]));
  // Candidates: anything cached, any in-flight per-PR load (the request slots,
  // GL-166), OR in the previous list — the last covers a PR whose first load is
  // still in flight (no cache entry yet) so a changed summary still bumps its
  // version.
  const candidateNums = new Set<number>(
    [
      ...PR_RESOURCE_KINDS.flatMap((kind) => [
        ...Object.keys(s.prResources[kind].data),
        ...Object.keys(s.prResources[kind].slots),
      ]),
      ...s.pullRequests.map((p) => String(p.num)),
    ].map(Number),
  );
  const detailData = s.prResources.detail.data;
  const stale: number[] = [];
  for (const num of candidateNums) {
    const summary = byNum.get(num);
    if (!summary) {
      stale.push(num); // PR left the list
      continue;
    }
    // Baseline = the cached detail (richest) if loaded, else the previous list
    // summary; both carry the compared fields. Without either we can't tell.
    const baseline = detailData[num] ?? prevByNum.get(num);
    if (baseline && !detailMatchesSummary(baseline, summary)) stale.push(num);
  }
  if (stale.length === 0) return {};
  return {
    prResources: evictPrResources(s.prResources, stale),
    // The stack is fetched with the detail, so it goes stale with it — a PR
    // whose summary changed may have been merged out of (or added to) a stack.
    prStacks: omitMany(s.prStacks, stale),
    // Bump the cache generation so any in-flight load that captured the old
    // value discards its write (commits loads keep their slot — see
    // `evictPrResources` — so the version is what covers them).
    prResourceVersion: bumpResourceVersions(s.prResourceVersion, stale),
  };
}
