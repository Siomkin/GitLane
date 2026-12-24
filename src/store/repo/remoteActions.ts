// Remote read + mutations for the Repository settings → Remotes panel and the
// per-remote account bindings (GL-129). The calls live here so the IPC boundary
// stays in one place — a component never imports `api` to invent a second data
// path (architecture-rules-react.md §1). The read publishes the list into the
// store's `remotes` slice (the panel and account resolution share it) and
// re-resolves the per-remote bindings, since which accounts apply depends on
// the remote list; the mutations stay thin (`git remote add/set-url/remove` via
// the real CLI) and `addRemote` / `setRemoteUrl` leave the post-write reload +
// repo `refresh` to the caller, which generation-guards them against a repo
// switch landing mid-await. `saveRemoteConfig` and `removeRemote` reload
// themselves, because they may also have to drop the old remote's pull requests.

import { api, type RemoteInfo } from "@/lib/api";
import { t } from "@/lib/i18n";
import { defaultRemote } from "@/lib/remotes/remoteAccounts";
import { effectiveRemoteInfo } from "@/lib/remotes/remoteForge";
import { useAccounts } from "@/store/accounts";
import { usePulls } from "@/store/pulls";
import { readRequestIsCurrent, repoSessionIsCurrent } from "./guards";
import {
  beginRemotesRequest,
  claimPrPrefetch,
  markRemotesReadyForPr,
  publishedRepoSession,
  remotesRequests,
  requestPrPrefetch,
} from "@/store/repoRequests";
import type { RepoGet, RepoSet, RepoState } from "./types";
import { reconcileRemoteTagsForRemotes } from "./tagRemoteStatus";

/** What the pull-request views depend on. HTTPS <-> SSH on one repository keeps
 * it, so switching protocol does not drop the loaded PRs. Covers both URLs: the
 * backend reads the fetch URL first, `effectiveRemoteInfo` the push URL. */
const forgeTarget = (remote: Parameters<typeof effectiveRemoteInfo>[0]): string =>
  JSON.stringify(
    [remote.fetchUrl, remote.pushUrl || remote.fetchUrl].map((url) => {
      const { host, path, provider } = effectiveRemoteInfo({ ...remote, fetchUrl: url, pushUrl: url });
      return [host, path, provider, remote.webUrlOverride ?? null];
    }),
  );

/** Whether the loaded pull requests may come from remote `name`: the default, a
 * remote the backend matched to the PR repository (`gh repo set-default`), or the
 * first recognised forge, which the backend falls through to. */
const mayDrivePulls = ({ remotes, forge }: Pick<RepoState, "remotes" | "forge">, name: string): boolean => {
  const fallback = defaultRemote(remotes);
  if (name === fallback?.name || name === forge?.prRemote || forge?.prRemotes?.includes(name)) return true;
  const ordered = fallback ? [fallback, ...remotes.filter((r) => r !== fallback)] : remotes;
  return ordered.find((r) => effectiveRemoteInfo(r).provider !== "other")?.name === name;
};

export function createRepoRemoteActions(
  set: RepoSet,
  get: RepoGet,
): Pick<
  RepoState,
  "listRemotes"
  | "addRemote"
  | "setRemoteUrl"
  | "setRemoteForgeConfig"
  | "saveRemoteConfig"
  | "probeRemoteForge"
  | "removeRemote"
> {
  // Resolve the open repo's path or throw — the panel only calls these with a
  // repo open, mirroring the `No repository` guard the write actions use.
  const repoPath = (): string => {
    const { summary } = get();
    if (!summary) throw new Error(t("errors:repo.noRepository"));
    return summary.path;
  };
  /** Re-read the repo after a remote changed. One full refresh publishes remotes
   * and forge together before it loads PRs; `listRemotes()` first would start that
   * load while `forge` still describes the old remote. It is only the fallback for
   * a refresh that was deferred or failed, so the panel still shows the new list. */
  const reloadAfterRemoteChange = async (path: string, session: number) => {
    if ((await get().refresh()) || !repoSessionIsCurrent(get, path, session)) return;
    await get()
      .listRemotes()
      .catch(() => undefined);
  };
  // `async` so the `repoPath()` guard surfaces as a rejected promise, not a
  // synchronous throw — matching every other store action (callers `await` these
  // inside a try/catch).
  return {
    listRemotes: async () => {
      const path = repoPath();
      const owner = {
        path,
        session: publishedRepoSession.current(),
        generation: beginRemotesRequest(),
      };
      let remotes: RemoteInfo[];
      try {
        remotes = await api.listRemotes(path);
      } catch (error) {
        // A superseded read no longer owns even its error. Resolve to the
        // currently published slice so UI callers cannot flash a stale failure
        // while the newer lane is still completing.
        if (!readRequestIsCurrent(get, remotesRequests, owner)) return get().remotes;
        throw error;
      }
      // Latest-started wins inside the current published repo session. The
      // session closes the same-path close/reopen hole; the lane token also
      // prevents a slow manual reload from overwriting a newer full refresh.
      if (readRequestIsCurrent(get, remotesRequests, owner)) {
        const remoteTags = reconcileRemoteTagsForRemotes(
          get().remotes,
          remotes,
          get().remoteTags,
        );
        set({ remotes, remoteTags });
        useAccounts.getState().syncRepoAccount(path);
        requestPrPrefetch(owner.session);
        markRemotesReadyForPr(owner.session, owner.generation);
        if (claimPrPrefetch(owner.session)) {
          void usePulls.getState().loadPullRequests(false, true);
        }
        return remotes;
      }
      return get().remotes;
    },
    addRemote: async (name, url) => api.addRemote(repoPath(), name, url),
    setRemoteUrl: async (name, url) => api.setRemoteUrl(repoPath(), name, url),
    setRemoteForgeConfig: async (name, forge, webUrl) => {
      await api.setRemoteForgeConfig(repoPath(), name, forge, webUrl);
    },
    saveRemoteConfig: async (name, changes) => {
      const path = repoPath();
      const session = publishedRepoSession.current();
      const current = get().remotes.find((r) => r.name === name);
      const targetChanged =
        current !== undefined &&
        mayDrivePulls(get(), name) &&
        forgeTarget(current) !==
          forgeTarget({
            // `set_remote_url` repoints a separate push URL too.
            fetchUrl: changes.url ?? current.fetchUrl,
            pushUrl: changes.url ?? current.pushUrl,
            forgeOverride: changes.forgeConfigChanged ? changes.forgeOverride : current.forgeOverride,
            webUrlOverride: changes.forgeConfigChanged ? changes.webUrlOverride : current.webUrlOverride,
          });
      let mayHaveMutated = false;
      const refreshPersisted = async () => {
        if (!mayHaveMutated || !repoSessionIsCurrent(get, path, session)) return;
        if (targetChanged) {
          usePulls.getState().reset();
          await reloadAfterRemoteChange(path, session);
          return;
        }
        await get()
          .listRemotes()
          .catch(() => undefined);
        if (repoSessionIsCurrent(get, path, session)) {
          void get().refresh();
        }
      };
      try {
        if (changes.url !== null) {
          await api.setRemoteUrl(path, name, changes.url);
          mayHaveMutated = true;
        }
        if (changes.forgeConfigChanged) {
          // `set_remote_forge_config` runs two independent git config writes, so
          // a failure inside it may still leave the first key persisted on disk.
          mayHaveMutated = true;
          await api.setRemoteForgeConfig(
            path,
            name,
            changes.forgeOverride,
            changes.webUrlOverride,
          );
        }
      } catch (error) {
        await refreshPersisted();
        throw error;
      }
      await refreshPersisted();
    },
    probeRemoteForge: async (webUrl) => api.probeRemoteForge(webUrl),
    removeRemote: async (name) => {
      const path = repoPath();
      const session = publishedRepoSession.current();
      const drovePulls = mayDrivePulls(get(), name);
      const output = await api.removeRemote(path, name);
      if (!repoSessionIsCurrent(get, path, session)) return output;
      if (drovePulls) usePulls.getState().reset();
      await reloadAfterRemoteChange(path, session);
      return output;
    },
  };
}
