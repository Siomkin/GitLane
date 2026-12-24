// Opening repositories handed in from the CLI or an OS open request (macOS
// `open -a GitLane <path>` / Dock drop). Keeps `restoreSession.ts` focused on
// persisted-tab reconciliation while sharing one multi-path & warm-open path.

import { api, type RepoSummary } from "@/lib/api";
import { isRemoteLocator, repoLabel } from "@/lib/paths";
import { groupedInsertIndex, pruneTabInfo, tabInfoFromSummary } from "@/lib/tabs";
import { repoIdentityKey } from "@/lib/worktrees";
import { beginTabLifetime, ensureTabLifetime, openIntent } from "@/store/repoRequests";
import {
  persistRecents,
  persistSession,
  persistTabInfo,
  readLastPath,
  upsertRecent,
} from "@/store/repo/session";
import { watchRepo } from "@/store/repo/watchQueue";
import { useUi } from "@/store/ui";
import {
  SESSION_RESTORE_PHASE,
  type RepoGet,
  type RepoSet,
  type RepoState,
} from "@/store/repo/types";

export interface OpenLaunchPathsOptions {
  /** Guard active-tab switches against discarding an unsaved in-app file draft.
   * Cold startup (`restoreSession`) has no editor open yet; warm external open
   * requests (`open-paths-requested`) must ask before switching tabs. */
  guarded: boolean;
}

/** Open one or more CLI / OS-supplied repository paths. Single targets route
 * straight through `loadRepo` (so non-repo / missing paths land on
 * `MissingRepoScreen`); multi-path requests probe each path in order, add every
 * valid repository to the tab strip without duplicates, toast invalid sibling
 * paths, and focus the first valid repository. */
export async function openLaunchPaths(
  set: RepoSet,
  get: RepoGet,
  rawPaths: string[],
  opts: OpenLaunchPathsOptions,
): Promise<void> {
  const paths = [...new Set(rawPaths.filter((p) => p.length > 0))];
  if (paths.length === 0) return;

  const activate = async (target: string) => {
    if (!opts.guarded && get().sessionRestorePhase === SESSION_RESTORE_PHASE.Restoring) {
      set({ sessionRestorePhase: SESSION_RESTORE_PHASE.Opening });
    }
    if (opts.guarded) {
      await get().guardDirtyFileView(() => get().loadRepo(target));
    } else {
      await get().loadRepo(target);
    }
  };

  if (paths.length === 1) {
    await activate(paths[0]);
    return;
  }

  const probeIntent = openIntent.current();
  const valid: RepoSummary[] = [];
  const seenCanonical = new Set<string>();
  const failed: Array<{ path: string; error: unknown }> = [];

  for (const path of paths) {
    try {
      const summary = await api.openRepo(path);
      if (!seenCanonical.has(summary.path)) {
        seenCanonical.add(summary.path);
        valid.push(summary);
      }
    } catch (error) {
      failed.push({ path, error });
    }
  }

  // A user navigation started while we were probing — stand down rather than
  // racing with or overwriting it.
  if (!openIntent.isCurrent(probeIntent)) return;

  if (valid.length === 0) {
    await activate(paths[0]);
    return;
  }

  for (const item of failed) {
    useUi.getState().showToast(item.error, "error", { repoPath: item.path });
  }

  // Insert all valid repositories in argument order (grouping linked worktrees
  // beside their parent repo) before focusing the first valid one, so the tab
  // strip preserves argument order even when every path is new.
  let openPaths = get().openPaths;
  let tabInfoByPath = { ...get().tabInfoByPath };
  let recents = get().recents;

  for (const summary of valid) {
    if (!openPaths.includes(summary.path)) {
      const at = groupedInsertIndex(openPaths, tabInfoByPath, repoIdentityKey(summary));
      openPaths = [...openPaths.slice(0, at), summary.path, ...openPaths.slice(at)];
      beginTabLifetime(summary.path);
    } else {
      ensureTabLifetime(summary.path);
    }
    tabInfoByPath[summary.path] = tabInfoFromSummary(summary);
  }

  // Record secondary repos in recents (reverse order so the first valid path
  // stays most-recent once `loadRepo` activates it).
  for (let i = valid.length - 1; i >= 1; i -= 1) {
    const summary = valid[i];
    recents = upsertRecent(recents, {
      path: summary.path,
      name: repoLabel(summary.path),
      branch: summary.headBranch,
      lastOpenedAt: Date.now(),
      mainPath: summary.mainPath ?? null,
    });
  }

  tabInfoByPath = pruneTabInfo(tabInfoByPath, openPaths);
  const currentLast = get().summary?.path ?? readLastPath();
  persistSession(openPaths, currentLast);
  persistTabInfo(tabInfoByPath);
  persistRecents(recents);
  set({ openPaths, tabInfoByPath, recents });

  const activePath = get().summary?.path ?? null;
  // On a guarded warm open the user may decline switching away from a dirty
  // draft, leaving `valid[0]` in the strip as a background tab — watch it too.
  for (const summary of opts.guarded ? valid : valid.slice(1)) {
    if (summary.path !== activePath && !isRemoteLocator(summary.path)) {
      void watchRepo(summary.path);
    }
  }

  await activate(valid[0].path);
}

export function createOpenExternalPathsAction(
  set: RepoSet,
  get: RepoGet,
): Pick<RepoState, "openExternalPaths"> {
  return {
    openExternalPaths: async (paths: string[]) => {
      await openLaunchPaths(set, get, paths, { guarded: true });
    },
  };
}
