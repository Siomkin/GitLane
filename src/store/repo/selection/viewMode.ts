// The range view's knobs (issue #692): which inspector a multi-commit
// selection shows, the range's display direction, and its one IPC read. Their
// own module — the commit-selection actions stay under the size ceiling, and
// the knobs belong to the range route the way compare/file-history own theirs.
// All three re-route what is *displayed* without ever touching the selection.

import { api, type CompareResult } from "@/lib/api";
import type { DiffWhitespace } from "@/lib/ui";
import { invalidateFileDiffReconciles } from "@/store/repo/fileDiff";
import { repoSessionIsCurrent } from "@/store/repo/guards";
import { publishedRepoSession } from "@/store/repoRequests";
import { requestLease } from "@/store/requestLease";
import {
  COMMIT_DIFF_ROUTE,
  commitDiffRouteFromRepo,
  type SelectionViewMode,
} from "@/store/selection";
import { ChangeSource, type RepoGet, type RepoSet, type RepoState } from "@/store/repo/types";
import { useUi } from "@/store/ui";

const rangeFilesGeneration = requestLease();

function stillTargetsRange(
  get: RepoGet,
  repoPath: string,
  repoSession: number,
  generation: number,
  base: string,
  head: string,
): boolean {
  const cur = get().rangeFiles;
  return (
    rangeFilesGeneration.isCurrent(generation) &&
    repoSessionIsCurrent(get, repoPath, repoSession) &&
    !!cur &&
    cur.repoPath === repoPath &&
    cur.base === base &&
    cur.head === head
  );
}

/** Reload the open committed file's diff under the current route. Clear the
 * previous route's patch immediately so a failed reload (or a null summary) can
 * never leave the old diff displayed under the new route's note surface. */
function refetchOpenCommitDiff(set: RepoSet, get: RepoGet): void {
  const { selectedFile } = get();
  if (selectedFile?.source !== ChangeSource.Commit) return;
  set({ fileDiff: null });
  void get().reselectFile(selectedFile.path, ChangeSource.Commit);
}

function refetchOpenDiffs(set: RepoSet, get: RepoGet): void {
  const { selectedFile, fileDiffFull, compare, fileHistory } = get();
  if (selectedFile) {
    invalidateFileDiffReconciles();
    set({ fileDiff: null });
    if (fileDiffFull) {
      void get().loadFullFileDiff();
    } else {
      void get().reselectFile(selectedFile.path, selectedFile.source);
    }
  }
  if (compare?.selectedPath) {
    const full = Boolean(compare.diffFull);
    set((s) => (s.compare ? { compare: { ...s.compare, selectedDiff: null } } : {}));
    void get().selectCompareFile(compare.selectedPath, full);
  }
  if (fileHistory?.selectedOid) {
    const full = Boolean(fileHistory.diffFull);
    void get().selectFileHistoryRevision(
      fileHistory.selectedOid,
      fileHistory.selectedPath ?? undefined,
      full,
    );
  }
}

/** Read the range on screen again after a failed load. Its endpoints have not
 * changed, so the inspector itself never asks twice. */
export function retryFailedRange(get: RepoGet): void {
  const { rangeFiles } = get();
  if (!rangeFiles?.error) return;
  const route = commitDiffRouteFromRepo({
    ...get(),
    selectionView: useUi.getState().selectionView,
  });
  if (
    route.kind === COMMIT_DIFF_ROUTE.Range &&
    route.base === rangeFiles.base &&
    route.head === rangeFiles.head
  ) {
    void get().fetchRangeFiles(route.base, route.head);
  }
}

export function createSelectionViewActions(
  set: RepoSet,
  get: RepoGet,
): Pick<
  RepoState,
  | "setSelectionView"
  | "setDiffWhitespace"
  | "setDiffWholeFile"
  | "swapRangeDirection"
  | "fetchRangeFiles"
> {
  return {
    // Switch a two-commit selection between the accumulated range view (default)
    // and the merged union. Persisted on `useUi` so the user's choice
    // carries to future selections and restarts; a no-op when already active.
    setSelectionView: (mode: SelectionViewMode) => {
      const ui = useUi.getState();
      if (ui.selectionView === mode) return;
      ui.setSelectionView(mode);
      refetchOpenCommitDiff(set, get);
    },

    // Update the persisted whitespace-ignore mode and refetch every currently
    // open store-backed diff in place. Only an explicit "Show full diff" choice
    // (`fileDiffFull` / `diffFull`) reloads uncapped — an untruncated filtered
    // result must never bypass the 20,000-line cap when filtering is turned off.
    // Prior patches are cleared immediately so a failed reload can never leave
    // a filtered diff displayed (and stageable) under the new mode.
    setDiffWhitespace: (mode: DiffWhitespace) => {
      const ui = useUi.getState();
      if (ui.diffWhitespace === mode) return;
      ui.setDiffWhitespace(mode);
      refetchOpenDiffs(set, get);
    },

    setDiffWholeFile: (wholeFile: boolean) => {
      const ui = useUi.getState();
      if (ui.diffWholeFile === wholeFile) return;
      ui.setDiffWholeFile(wholeFile);
      refetchOpenDiffs(set, get);
    },

    // Flip the range view's display direction: the newest pick becomes the diff
    // base. The route derives its base/head from `rangeSwapped`, so flipping
    // re-routes the open file's diff and the inspector's file list.
    swapRangeDirection: () => {
      set((s) => ({ rangeSwapped: !s.rangeSwapped }));
      refetchOpenCommitDiff(set, get);
    },

    // One compare_refs read for the range view's current endpoints, stored on
    // `rangeFiles` keyed by `(repoPath, base, head)` behind a request-lease and
    // repo-session guard so out-of-order responses can never overwrite newer
    // endpoints or another repository's state.
    fetchRangeFiles: async (base: string, head: string): Promise<CompareResult | null> => {
      const repoPath = get().summary?.path;
      if (!repoPath) return null;
      const generation = rangeFilesGeneration.claim();
      const repoSession = publishedRepoSession.current();
      set({
        rangeFiles: {
          repoPath,
          base,
          head,
          files: [],
          spanned: null,
          loading: true,
          error: null,
        },
      });
      try {
        const result = await api.compareRefs(repoPath, base, head);
        if (!stillTargetsRange(get, repoPath, repoSession, generation, base, head)) return null;
        set({
          rangeFiles: {
            repoPath,
            base,
            head,
            files: result.files,
            spanned: result.ahead + result.behind,
            loading: false,
            error: null,
          },
        });
        return result;
      } catch (e) {
        if (!stillTargetsRange(get, repoPath, repoSession, generation, base, head)) return null;
        set({
          rangeFiles: {
            repoPath,
            base,
            head,
            files: [],
            spanned: null,
            loading: false,
            error: String(e),
          },
        });
        return null;
      }
    },
  };
}
