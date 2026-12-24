// Session-scoped, read-only probe for tags on the default remote's fetch
// endpoint. Runs outside `trackNet` so it never blocks or collides with
// active fetches, coalesces concurrent requests per (repo, remote), guards
// against repo switches and concurrent tag mutations, and fails silently to
// `unknown` without raising error toasts.

import { api, RefKind, type RemoteInfo, type RemoteTagEntry, type RepoGraph } from "@/lib/api";
import { friendlyGitError } from "@/lib/gitError";
import { defaultRemote } from "@/lib/remotes/remoteAccounts";
import { RemoteTagsProbeStatus } from "@/lib/tagRemoteStatus";
import { useAccounts } from "@/store/accounts";
import { repoStillDisplayed } from "./guards";
import { publishedRepoSession } from "@/store/repoRequests";
import { emptyRemoteTags, type RemoteTagsState, type RepoGet, type RepoSet } from "./types";

let mutationGeneration = 0;
let inFlight: { key: string; promise: Promise<void> } | null = null;

/** Canonical endpoint signature for a named remote (`name + fetchUrl + pushUrl`),
 * captured before an async tag write so an in-flight push/delete cannot apply an
 * optimistic update after the remote has been repointed. */
export function remoteEndpointSignature(
  remotes: readonly RemoteInfo[],
  remoteName: string,
): string | null {
  const target = remotes.find((remote) => remote.name === remoteName);
  if (!target) return null;
  return `${target.name}\0${target.fetchUrl}\0${target.pushUrl}`;
}

function defaultRemoteSignature(remotes: readonly RemoteInfo[]): string | null {
  const target = defaultRemote(remotes);
  if (!target) return null;
  return `${target.name}\0${target.fetchUrl}\0${target.pushUrl}`;
}

function probeKey(repoPath: string, signature: string): string {
  return `${repoPath}\0${signature}`;
}

/** Drop module probe state — for tests. */
export function resetRemoteTagsProbe(): void {
  mutationGeneration = 0;
  inFlight = null;
}

/** Advance generation and drop coalescing state on repo switch or default-remote
 * change so any in-flight probe from the previous endpoint is discarded. */
export function invalidateRemoteTagsProbe(): void {
  mutationGeneration += 1;
  inFlight = null;
}

/** When the default remote's identity or effective fetch/push URLs change
 * (add/remove/repoint/re-select default), invalidate any cached snapshot and
 * outstanding probes so stale badges never describe the old endpoint. */
export function reconcileRemoteTagsForRemotes(
  prevRemotes: readonly RemoteInfo[],
  nextRemotes: readonly RemoteInfo[],
  current: RemoteTagsState,
): RemoteTagsState {
  if (defaultRemoteSignature(prevRemotes) === defaultRemoteSignature(nextRemotes)) {
    return current;
  }
  invalidateRemoteTagsProbe();
  return emptyRemoteTags;
}

function findTagInGraph(
  graph: RepoGraph | null,
  name: string,
): { oid: string; peeledOid: string | null } | null {
  if (!graph) return null;
  for (const commit of graph.commits) {
    for (const ref of commit.refs) {
      if (ref.kind === RefKind.Tag && ref.name === name) {
        const oid = ref.targetOid ?? commit.id;
        const peeledOid = ref.targetOid && ref.targetOid !== commit.id ? commit.id : null;
        return { oid, peeledOid };
      }
    }
  }
  return null;
}

function hasLocalTags(graph: RepoGraph | null): boolean {
  if (!graph) return false;
  return graph.commits.some((commit) =>
    commit.refs.some((ref) => ref.kind === RefKind.Tag),
  );
}

/** Query `list_remote_tags` for the repository's default remote fetch endpoint.
 * Coalesces concurrent calls and never throws or toasts. */
export function refreshRemoteTags(
  set: RepoSet,
  get: RepoGet,
  opts?: { force?: boolean },
): Promise<void> {
  const { summary, remotes, remoteTags } = get();
  if (!summary) return Promise.resolve();
  const target = defaultRemote(remotes);
  const targetRemote = target?.name ?? null;
  const startSignature = defaultRemoteSignature(remotes);
  if (!targetRemote || !startSignature) {
    if (
      remoteTags.remote !== null ||
      remoteTags.status !== RemoteTagsProbeStatus.Idle ||
      remoteTags.tags !== null
    ) {
      set({ remoteTags: emptyRemoteTags });
    }
    return Promise.resolve();
  }
  if (
    !opts?.force &&
    remoteTags.remote === targetRemote &&
    remoteTags.status === RemoteTagsProbeStatus.Ready
  ) {
    return Promise.resolve();
  }

  const repoPath = summary.path;
  const key = probeKey(repoPath, startSignature);
  if (inFlight && inFlight.key === key) {
    return inFlight.promise;
  }

  const startGeneration = mutationGeneration;
  const startSession = publishedRepoSession.current();
  const sameRemote = remoteTags.remote === targetRemote;
  set({
    remoteTags: {
      remote: targetRemote,
      status: RemoteTagsProbeStatus.Loading,
      tags: sameRemote ? remoteTags.tags : null,
      truncated: sameRemote ? remoteTags.truncated : false,
      pushMatchesFetch: sameRemote ? remoteTags.pushMatchesFetch : false,
      checkedAt: sameRemote ? remoteTags.checkedAt : null,
      error: null,
    },
  });

  const auth = useAccounts.getState().transportAuthForRemote(targetRemote, "fetch");
  let needsResync = false;

  const promise = api
    .listRemoteTags(repoPath, targetRemote, auth)
    .then((result) => {
      if (
        !repoStillDisplayed(get, repoPath) ||
        publishedRepoSession.current() !== startSession ||
        defaultRemoteSignature(get().remotes) !== startSignature
      ) {
        return;
      }
      if (mutationGeneration !== startGeneration) {
        // A tag push/delete happened after this probe started; discard the
        // older snapshot so it cannot revert the optimistic state, and schedule
        // a fresh probe once this slot clears.
        needsResync = true;
        return;
      }
      set({
        remoteTags: {
          remote: result.remote,
          status: RemoteTagsProbeStatus.Ready,
          tags: result.tags,
          truncated: result.truncated,
          pushMatchesFetch: result.pushMatchesFetch,
          checkedAt: Date.now(),
          error: null,
        },
      });
    })
    .catch((err: unknown) => {
      if (
        !repoStillDisplayed(get, repoPath) ||
        publishedRepoSession.current() !== startSession ||
        defaultRemoteSignature(get().remotes) !== startSignature
      ) {
        return;
      }
      if (mutationGeneration !== startGeneration) {
        // A tag mutation landed while this older probe was in flight and then
        // failed; discard the stale error and schedule a fresh resync so
        // `status` never stays stuck in `"loading"`.
        needsResync = true;
        return;
      }
      set({
        remoteTags: {
          remote: targetRemote,
          status: RemoteTagsProbeStatus.Error,
          tags: null,
          truncated: false,
          pushMatchesFetch: false,
          checkedAt: Date.now(),
          error: friendlyGitError(err),
        },
      });
    })
    .finally(() => {
      if (inFlight?.promise === promise) {
        inFlight = null;
      }
      if (needsResync) {
        void refreshRemoteTags(set, get, { force: true });
      }
    });

  inFlight = { key, promise };
  return promise;
}

/** Piggyback a remote tag refresh after a successful fetch when the repo has a
 * remote and either local tags or a previously loaded snapshot. */
export function maybeRefreshRemoteTagsAfterFetch(set: RepoSet, get: RepoGet): void {
  const { summary, remotes, graph, remoteTags } = get();
  if (!summary || remotes.length === 0) return;
  if (!hasLocalTags(graph) && remoteTags.status === RemoteTagsProbeStatus.Idle) return;
  void refreshRemoteTags(set, get, { force: true });
}

/** Record an optimistic tag push on the default remote. Always advances
 * `mutationGeneration` and clears any matching in-flight probe; mutates the
 * cached fetch-endpoint snapshot only when `pushMatchesFetch` is true. */
export function recordRemoteTagPushed(
  set: RepoSet,
  get: RepoGet,
  remote: string,
  name: string,
  expectedEndpoint?: string | null,
  entryOverride?: RemoteTagEntry,
): void {
  const { summary, remotes, remoteTags, graph } = get();
  if (!summary) return;
  const currentSig = defaultRemoteSignature(remotes);
  if (expectedEndpoint !== undefined && currentSig !== expectedEndpoint) {
    return;
  }
  const activeRemote = remoteTags.remote ?? defaultRemote(remotes)?.name ?? null;
  if (activeRemote !== remote) return;

  mutationGeneration += 1;
  if (currentSig && inFlight?.key === probeKey(summary.path, currentSig)) {
    inFlight = null;
  }

  if (!remoteTags.pushMatchesFetch || remoteTags.tags === null || remoteTags.remote !== remote) {
    return;
  }
  const entry = entryOverride ?? findTagInGraph(graph, name);
  if (!entry) return;
  set({
    remoteTags: {
      ...remoteTags,
      status: RemoteTagsProbeStatus.Ready,
      tags: { ...remoteTags.tags, [name]: entry },
      error: null,
    },
  });
}

/** Record an optimistic remote tag delete on the default remote. Always
 * advances `mutationGeneration` and clears any matching in-flight probe;
 * removes the entry from the cached fetch snapshot only when `pushMatchesFetch`
 * is true. */
export function recordRemoteTagDeleted(
  set: RepoSet,
  get: RepoGet,
  remote: string,
  name: string,
  expectedEndpoint?: string | null,
): void {
  const { summary, remotes, remoteTags } = get();
  if (!summary) return;
  const currentSig = defaultRemoteSignature(remotes);
  if (expectedEndpoint !== undefined && currentSig !== expectedEndpoint) {
    return;
  }
  const activeRemote = remoteTags.remote ?? defaultRemote(remotes)?.name ?? null;
  if (activeRemote !== remote) return;

  mutationGeneration += 1;
  if (currentSig && inFlight?.key === probeKey(summary.path, currentSig)) {
    inFlight = null;
  }

  if (!remoteTags.pushMatchesFetch || remoteTags.tags === null || remoteTags.remote !== remote) {
    return;
  }
  if (!Object.prototype.hasOwnProperty.call(remoteTags.tags, name)) return;
  const nextTags = { ...remoteTags.tags };
  delete nextTags[name];
  set({
    remoteTags: {
      ...remoteTags,
      tags: nextTags,
    },
  });
}
