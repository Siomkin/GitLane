// Opening a repository and reading its shape: the commit graph, history
// search, branch list, and ancestry queries — plus the filesystem watcher and
// the onboarding path (clone / init / recents). Mirrors `commands/repo.rs`.

import { invoke } from "@/lib/api/invoke";
import { isRemoteLocator, withLocator } from "@/lib/paths";
import {
  branchInfoSchema,
  droppedPathProbeSchema,
  historySearchPageSchema,
  rangeCommitsSchema,
  recentStatusSchema,
  repoGraphFastSchema,
  repoSummarySchema,
} from "@/lib/api/schemas";
import { parse } from "@/lib/api/validate";
import { z } from "zod";
import type {
  BranchInfo,
  GitTransportAuthRef,
  HistorySearchPage,
  HistorySearchQuery,
  RangeCommits,
  RecentStatus,
  RepoGraph,
  RepoSummary,
} from "./types";

export const repoApi = {
  /** For a repository opened over SSH, the host reports its own paths; they
   * come back as locators on the same host so tabs and recents keep one key. */
  openRepo: async (path: string): Promise<RepoSummary> => {
    const summary = parse(repoSummarySchema, await invoke("open_repo", { path }), "open_repo");
    if (!isRemoteLocator(path)) return summary;
    return {
      ...summary,
      path: withLocator(path, summary.path),
      workdir: summary.workdir === null ? null : withLocator(path, summary.workdir),
      ...(summary.mainPath ? { mainPath: withLocator(path, summary.mainPath) } : {}),
    };
  },

  commitGraph: async (path: string, limit?: number): Promise<RepoGraph> =>
    parse(repoGraphFastSchema, await invoke("commit_graph", { path, limit: limit ?? null }), "commit_graph"),

  searchHistory: async (path: string, query: HistorySearchQuery): Promise<HistorySearchPage> =>
    parse(historySearchPageSchema, await invoke("search_history", { path, query }), "search_history"),

  /** HEAD-tree paths (files + directories) containing `filter`, for the
   * advanced search's File-path autosuggest. */
  suggestTreePaths: async (path: string, filter: string, limit?: number) =>
    parse(
      z.array(z.string()),
      await invoke("suggest_tree_paths", { path, filter, limit: limit ?? null }),
      "suggest_tree_paths",
    ),

  listBranches: async (path: string): Promise<BranchInfo[]> =>
    parse(z.array(branchInfoSchema), await invoke("list_branches", { path }), "list_branches"),

  /** True when `to` can be fast-forwarded to `from` (from is a descendant of to). */
  canFastForward: async (path: string, from: string, to: string) =>
    parse(z.boolean(), await invoke("can_fast_forward", { path, from, to }), "can_fast_forward"),

  /** The commits `base..head` would carry, newest first. Graph-only — pair it
   * with [`compareRefs`] for the file/line totals. `truncated` means the
   * backend's range cap cut the list short. */
  rangeCommits: async (path: string, base: string, head: string): Promise<RangeCommits> =>
    parse(
      rangeCommitsSchema,
      await invoke("range_commits", { path, base, head }),
      "range_commits",
    ),

  /** Which of `candidates` `head` descends from, nearest first. Candidates that
   * don't resolve are skipped rather than failing the call. */
  ancestorRefs: async (path: string, head: string, candidates: string[]): Promise<string[]> =>
    parse(
      z.array(z.string()),
      await invoke("ancestor_refs", { path, head, candidates }),
      "ancestor_refs",
    ),

  /** The branch a new pull request from `head` should target by default:
   * gh's `branch.<head>.gh-merge-base` override, else the remote's default
   * branch from `refs/remotes/<remote>/HEAD`. Null when neither is known. */
  defaultBaseBranch: async (path: string, head: string) =>
    parse(
      z.string().nullable(),
      await invoke("default_base_branch", { path, head }),
      "default_base_branch",
    ),

  /** Clone `url` into `dest`, streaming `clone-progress` events while it runs.
   * Resolves with the cloned repo's path; the caller then opens it. Reject with
   * the git failure text (classified UI-side into exists/auth/unreachable). */
  cloneRepo: async (url: string, dest: string, auth?: GitTransportAuthRef | null) =>
    parse(
      z.string(),
      await invoke("clone_repo", { url, dest, auth: auth ?? null }),
      "clone_repo",
    ),

  /** Cancel an in-flight {@link cloneRepo}. Rejects once publication has won
   * the atomic backend race, so callers must keep the success path active. */
  cancelClone: () => invoke<void>("cancel_clone"),

  /** Initialize a new repo at `parent`/`name` on `branch`, optionally seeding a
   * README and a `.gitignore` template. Resolves with the new repo's path. */
  initRepo: async (
    parent: string,
    name: string,
    branch: string,
    readme: boolean,
    gitignore: string,
  ) =>
    parse(
      z.string(),
      await invoke("init_repo", { parent, name, branch, readme, gitignore }),
      "init_repo",
    ),

  /** Initialize an already-existing, possibly non-empty directory as a repo
   * in place (the missing-repo screen's "Initialize as git repo" recovery
   * action, GL-153, and the folder-drop init flow, #717) — no README/.gitignore
   * scaffolding. When `preserveExistingGit` is true, any pre-existing `.git`
   * entry (including a dangling worktree pointer) is refused untouched.
   * Resolves with the canonical repo path from the post-init open probe. */
  initRepoInPlace: async (path: string, opts?: { preserveExistingGit?: boolean }) =>
    parse(
      z.string(),
      await invoke(
        "init_repo_in_place",
        opts?.preserveExistingGit ? { path, preserveExistingGit: true } : { path },
      ),
      "init_repo_in_place",
    ),

  /** Classify the paths dropped onto the window (issue #717): file / missing /
   * folder / repository (with its canonical root), one entry per dropped path
   * in drop order. The open/init decisions are made from these verdicts. */
  probeDroppedPaths: async (paths: string[]) =>
    parse(
      z.array(droppedPathProbeSchema),
      await invoke("probe_dropped_paths", { paths }),
      "probe_dropped_paths",
    ),

  /** Presence + current branch for each recent repo path (missing-path + branch
   * info for the onboarding "Recent" list). */
  /** A repository opened over SSH is never probed on this disk: it reports as
   * present, and opening it is what reaches (and checks) its host. */
  recentsStatus: async (paths: string[]): Promise<RecentStatus[]> => {
    const local = paths.filter((p) => !isRemoteLocator(p));
    const probed = local.length
      ? parse(z.array(recentStatusSchema), await invoke("recents_status", { paths: local }), "recents_status")
      : [];
    const byPath = new Map(probed.map((status) => [status.path, status]));
    return paths.flatMap((path) => {
      if (isRemoteLocator(path)) {
        return [{ path, exists: true, branch: null, isWorktree: false, mainPath: null }];
      }
      const status = byPath.get(path);
      return status ? [status] : [];
    });
  },

  /** Reveal `path` in the OS file manager (Finder/Explorer). */
  revealPath: (path: string) => invoke<void>("reveal_path", { path }),

  /** Start watching `path` (one watch per open tab); the backend emits
   * `repo-changed` events tagged with this path on any change. Linked
   * worktrees also cover their private gitdir and shared common dir. */
  watchRepo: (path: string) => invoke<void>("watch_repo", { path }),

  /** Stop watching `path` (its tab closed). Unknown paths are a no-op. */
  unwatchRepo: (path: string) => invoke<void>("unwatch_repo", { path }),

  /** Drain any CLI or cold-start OS-opened repository paths queued before the
   * webview finished booting, and latch the backend ready for warm open events. */
  takeLaunchPaths: async (): Promise<string[]> =>
    parse(z.array(z.string()), await invoke("take_launch_paths"), "take_launch_paths"),
};
