// The lazily-loaded per-PR resources — detail (+ its stack), checks, the full
// verified commit list, the diff, and review threads. Each is one call to the
// shared loader in `pullsResource.ts`, which owns the slot/version guards; what
// lives here is only the per-resource fetch and how its result is published.

import { api } from "@/lib/api";
import { detailToPr, uiCommits, type PrDetail } from "@/lib/prs";
import type { PullsGet, PullsSet, PullsState } from "@/store/pulls";
import { storeLinks } from "@/store/links";
import { detailBehindList } from "@/store/pullsCache";
import {
  loadPrResource,
  omit,
  patchPrResource,
  PR_RESOURCE,
  type PrResources,
} from "@/store/pullsResource";

// Cache a fetched detail. Its commits are the capped, unverified fast path, so
// the full list already loaded for the same head and base is carried over;
// otherwise the applied marker is dropped so the lazy commits fetch re-runs.
function publishDetail(s: PullsState, fresh: PrDetail): PrResources {
  const { detail, commits } = s.prResources;
  const cached = detail.data[fresh.num];
  const keepCommits =
    fresh.num in commits.data &&
    !!fresh.headOid &&
    cached?.headOid === fresh.headOid &&
    cached.base === fresh.base;
  const next = keepCommits ? { ...fresh, commits: cached.commits } : fresh;
  return patchPrResource(
    keepCommits
      ? s.prResources
      : patchPrResource(s.prResources, PR_RESOURCE.Commits, {
          data: omit(commits.data, fresh.num),
        }),
    PR_RESOURCE.Detail,
    { data: { ...detail.data, [fresh.num]: next } },
  );
}

export function createPrResourceActions(
  set: PullsSet,
  get: PullsGet,
): Pick<
  PullsState,
  "loadPrDetail" | "loadPrChecks" | "loadPrCommits" | "loadPrDiff" | "loadPrThreads"
> {
  return {
    // Cached by number — re-opening a previously-viewed PR is instant, until the
    // list reports newer activity on it.
    loadPrDetail: async (num, force) => {
      // Threads carry no timestamp of their own, so cached ones reload alongside.
      const reloadThreads =
        num in get().prResources.threads.data && detailBehindList(get(), num);
      const detailLoad = loadPrResource(set, get, {
        kind: PR_RESOURCE.Detail,
        num,
        force,
        skip: (s) => num in s.prResources.detail.data && !detailBehindList(s, num),
        // The stack rides the detail request rather than owning a lazy slot of its
        // own: it is one small GraphQL read, the card renders with the PR body, and
        // it inherits the shared staleness guards instead of duplicating them. A
        // stack read that fails must not cost the user the whole PR detail.
        fetch: (path, n, account) =>
          Promise.all([
            api.pullRequestDetail(path, n, account),
            api.pullRequestStack(path, n, account).catch(() => undefined),
          ]),
        publish: (s, [detail, stack]) => ({
          prResources: publishDetail(s, detailToPr(detail, storeLinks.openRepo().forge)),
          // Stacked → publish. Confirmed unstacked (null) → clear, so a stack this
          // PR left doesn't linger. Unreadable (undefined) → keep whatever was
          // there; a failed read is not evidence the stack is gone. Collapsing the
          // two let one transient GraphQL blip delete a working stack card, which —
          // with a cached detail short-circuiting the next load — never came back
          // until a forced refresh.
          prStacks:
            stack === undefined
              ? s.prStacks
              : stack === null
                ? omit(s.prStacks, num)
                : { ...s.prStacks, [num]: stack },
        }),
      });
      await Promise.all([detailLoad, reloadThreads && get().loadPrThreads(num, true)]);
    },

    // Lazily loaded (the slow statusCheckRollup) and cached by number. Unlike its
    // siblings an unforced load also skips while one is already in flight — the
    // Checks tab polls, so a slow rollup would otherwise stack up requests.
    loadPrChecks: (num, force) =>
      loadPrResource(set, get, {
        kind: PR_RESOURCE.Checks,
        num,
        force,
        skip: (s) => !!s.prResources.checks.slots[num] || num in s.prResources.checks.data,
        fetch: (path, n, account) => api.pullRequestChecks(path, n, account),
      }),

    // Lazily fetch the full, verified commit list (paginated GraphQL) and replace
    // the cached detail's capped `gh pr view` commits. Supplementary: on failure
    // keep the fast-path list rather than blanking the Commits tab.
    loadPrCommits: (num, force) => {
      // A precondition rather than a cache check — this load patches the cached
      // detail's commits, so without one there is nothing to patch even when forced.
      if (!get().prResources.detail.data[num]) return Promise.resolve();
      return loadPrResource(set, get, {
        kind: PR_RESOURCE.Commits,
        num,
        force,
        fetch: (path, n, account) => api.pullRequestCommits(path, n, account),
        publish: (s, result) => {
          const detail = s.prResources.detail.data[num];
          // The detail was evicted under us — there is nothing left to patch.
          if (!detail) return {};
          return {
            prResources: patchPrResource(
              patchPrResource(s.prResources, PR_RESOURCE.Detail, {
                data: {
                  ...s.prResources.detail.data,
                  [num]: { ...detail, commits: uiCommits(result.commits, storeLinks.openRepo().forge) },
                },
              }),
              PR_RESOURCE.Commits,
              {
                data: {
                  ...s.prResources.commits.data,
                  [num]: { truncated: result.truncated },
                },
              },
            ),
          };
        },
      });
    },

    // Lazily loaded (the full `gh pr diff`, parsed server-side) and cached by number.
    loadPrDiff: (num, force) =>
      loadPrResource(set, get, {
        kind: PR_RESOURCE.Diff,
        num,
        force,
        fetch: (path, n, account) => api.pullRequestDiff(path, n, account),
      }),

    // Lazily loaded (GraphQL review threads) and cached by number.
    // The API result is structurally the payload ({ threads, truncated }), so the
    // default publish caches it whole.
    loadPrThreads: (num, force) =>
      loadPrResource(set, get, {
        kind: PR_RESOURCE.Threads,
        num,
        force,
        // A failed in-place reload keeps the old threads on screen; retry it on
        // the next pass instead of treating them as current.
        skip: ({ prResources: { threads } }) => num in threads.data && !(num in threads.errors),
        fetch: (path, n, account) => api.pullRequestReviewThreads(path, n, account),
      }),
  };
}
