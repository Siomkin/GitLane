// Background reconcile for the open working-tree file diff (GL-123). The
// watcher-driven `refresh` refreshes the changed-files list (right panel), but
// the diff of the file currently open in the viewer is a separate slice
// (`fileDiff`) that `refresh` doesn't touch — so a file edited on disk while
// its diff is open would stay stale until the user re-clicked it. This module
// refetches that open diff after a refresh, so an external edit lands live.
//
// Quiet by design: it never touches `diffLoading`, so a watcher tick never
// flashes the diff spinner (the diff already on screen stays put until the new
// one arrives); cf. `refreshCompare`, which likewise reconciles in place.

import { api } from "@/lib/api";
import { fileViewHoldsDraft } from "@/store/fileViewState";
import { requestLease } from "@/store/requestLease";
import { ChangeSource, type RepoGet, type RepoSet } from "./types";
import { COMMIT_DIFF_ROUTE, commitDiffRoute, sameCommitDiffRoute } from "@/store/selection";
import { useUi } from "@/store/ui";

// Overlapping reconciles (watcher ticks outpacing a slow `file_diff`) resolve
// newest-wins: an older response that lands after a newer reconcile started must
// not publish over it.
const reconciles = requestLease();

/** Drop any in-flight reconcile. Called by the foreground loaders
 * (`selectFile`/`loadFullFileDiff`) so a reconcile that started before them
 * can't publish over their fresher result after they complete — the
 * `diffLoading` check below only covers the window while they're in flight. */
export function invalidateFileDiffReconciles(): void {
  reconciles.claim();
}

/** True when the live `selectedFile` still targets exactly `path` *as* `source`
 * in `repo`. A stale-response guard: a slow refetch mustn't clobber a newer
 * selection, a repo switch, or — for the same path — a switch between the
 * staged and unstaged rows (an unstaged diff must never publish into a staged
 * selection). Commit selections are never targeted — they read immutable oids. */
function stillSelected(get: RepoGet, repoPath: string, path: string, source: ChangeSource): boolean {
  const sel = get().selectedFile;
  return (
    get().summary?.path === repoPath &&
    !!sel && sel.source === source && sel.path === path
  );
}

/**
 * Refetch the open working-tree file's diff and publish it into `fileDiff`.
 * Best-effort and fire-and-forget: called by `refresh` after the changed-files
 * list is updated so the open diff follows an external edit. Bails (touching no
 * state) if a newer reconcile, a selection/repo change, or a foreground diff
 * load happened while the request was in flight.
 */
export async function reconcileFileDiff(set: RepoSet, get: RepoGet, repoPath: string): Promise<void> {
  const sel = get().selectedFile;
  if (!sel) return;
  // A committed file's diff reads immutable oids — except in a merged selection
  // that includes the WIP row, whose diff ends at the live working tree.
  const route = commitDiffRoute({
    source: sel.source,
    wipSelected: get().wipSelected,
    selectedCommit: get().selectedCommit,
    selectionDiff: get().selectionDiff,
  });
  if (sel.source === ChangeSource.Commit && route.kind !== COMMIT_DIFF_ROUTE.WorkingUnion) return;
  const { path, source } = sel;
  // Honor only an explicit "Show full diff" choice (`fileDiffFull`), never
  // infer from `truncated === false`: an untruncated filtered or small diff
  // must stay capped if an external edit later grows it past the 20,000-line
  // limit.
  const full = get().fileDiffFull;
  const { diffWhitespace: whitespace, diffWholeFile: wholeFile } = useUi.getState();
  const token = reconciles.claim();
  try {
    // `source` is honored as-is: a file that moved buckets (unstaged→staged)
    // keeps its selection source until the user picks a row again, so an
    // unstaged-sourced file now only in the index shows an empty diff rather
    // than being silently retargeted to the other bucket.
    const fileDiff =
      route.kind === COMMIT_DIFF_ROUTE.WorkingUnion
        ? await api.compareFileDiff(repoPath, route.base, null, path, full, whitespace, wholeFile)
        : await api.fileDiff(repoPath, path, source === ChangeSource.Staged, full, whitespace, wholeFile);
    if (!reconciles.isCurrent(token)) return;
    if (useUi.getState().diffWhitespace !== whitespace) return;
    if (useUi.getState().diffWholeFile !== wholeFile) return;
    if (!stillSelected(get, repoPath, path, source)) return;
    // The union can flip between committed-only and working-tree while this
    // fetch is out (a commit lands, WIP leaves the pick) — a compare-sourced
    // diff must not publish into the other mode.
    const next = commitDiffRoute({
      source,
      wipSelected: get().wipSelected,
      selectedCommit: get().selectedCommit,
      selectionDiff: get().selectionDiff,
    });
    if (!sameCommitDiffRoute(route, next)) return;
    // A foreground load (`selectFile`/`loadFullFileDiff`) owns the pane while
    // `diffLoading` is up; it will land fresher content, so don't race it.
    if (get().diffLoading) return;
    // Never downgrade an expanded diff: if "show full" landed while this capped
    // fetch was in flight, dropping its capped result here keeps the expanded
    // view; the next tick reads `fileDiffFull === true` and refetches full.
    if (!full && get().fileDiffFull) return;
    const view = get().fileView;
    if (view?.surface === "diff" && fileViewHoldsDraft(view)) return;
    set({ fileDiff });
  } catch {
    // best-effort background reconcile: keep the prior diff on failure
  }
}
