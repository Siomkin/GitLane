// Index writes: staging and unstaging whole files, folder roll-ups, and single
// hunks/lines/line ranges, plus the working-tree hunk discard and line-range
// revert. Every one re-points the file selection after its refresh so the diff
// pane never renders a bucket the path just left.

import { api } from "@/lib/api";
import { operationFileGuard, stageAllGuardMessage, unstageAllGuardMessage } from "@/lib/advancedRepoState";
import {
  ChangeSource,
  type RepoGet,
  type RepoSet,
  type RepoState,
  type WorkingChangeSource,
} from "@/store/repo/types";
import {
  captureFileSelection,
  captureOwner,
  fileSelectionIsCurrent,
  guardedPathMessage,
  ownerIsCurrent,
  refreshIfCurrent,
  renamePaths,
  toastAdvancedGuard,
  toastWriteError,
  withRenameCounterparts,
} from "./shared";

/** After a hunk/line patch: refresh, then keep the patched file selected —
 * on the side the patch targeted if it still has changes there, else the other
 * side, else clear the selection — unless the repo or the file selection moved
 * on while the write ran. */
async function reselectAfterPatch(
  set: RepoSet,
  get: RepoGet,
  path: string,
  staged: boolean,
  owner: ReturnType<typeof captureOwner>,
  fileSelection: ReturnType<typeof captureFileSelection>,
): Promise<void> {
  const refreshed = await refreshIfCurrent(get, owner);
  if (!refreshed || !fileSelectionIsCurrent(get, fileSelection)) return;
  const { changes } = get();
  const preferred: WorkingChangeSource = staged ? ChangeSource.Staged : ChangeSource.Unstaged;
  const fallback: WorkingChangeSource = staged ? ChangeSource.Unstaged : ChangeSource.Staged;
  if (changes[preferred].some((file) => file.path === path)) {
    await get().reselectFile(path, preferred);
  } else if (changes[fallback].some((file) => file.path === path)) {
    await get().reselectFile(path, fallback);
  } else if (ownerIsCurrent(get, owner) && fileSelectionIsCurrent(get, fileSelection)) {
    set({ selectedFile: null, fileDiff: null });
  }
}

const unstageGuard = (get: RepoGet, paths: string[]): string | null =>
  operationFileGuard(get().operation, paths) ??
  paths.map((path) => guardedPathMessage(get, path)).find(Boolean) ??
  null;

/** A hunk or line patch taken out of the index is an unstage too. */
const patchGuard = (get: RepoGet, path: string, staged: boolean) =>
  staged ? unstageGuard(get, [path]) : guardedPathMessage(get, path);

export function createStagingActions(
  set: RepoSet,
  get: RepoGet,
): Pick<
  RepoState,
  | "stageFile"
  | "unstageFile"
  | "stagePaths"
  | "unstagePaths"
  | "applyHunk"
  | "discardHunk"
  | "applyLine"
  | "applyLineRange"
  | "revertLineRange"
  | "stageAll"
  | "unstageAll"
> {
  return {
    stageFile: async (path) => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      const fileSelection = captureFileSelection(get);
      if (toastAdvancedGuard(guardedPathMessage(get, path))) return;
      try {
        // A worktree rename shows as one "R" entry naming the new path, but its
        // old path is still deleted in the index. Stage both together so the
        // index records a single rename instead of leaving the deletion behind
        // as a separate unstaged "D" (GL-127).
        await api.stageFiles(summary.path, renamePaths(get().changes.unstaged, path) ?? [path]);
        if (
          await refreshIfCurrent(get, owner) &&
          fileSelectionIsCurrent(get, fileSelection)
        ) {
          await get().reselectFile(path, ChangeSource.Staged);
        }
      } catch (e) {
        toastWriteError(get, owner, e, () => get().stageFile(path));
      }
    },

    unstageFile: async (path) => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      const fileSelection = captureFileSelection(get);
      if (toastAdvancedGuard(unstageGuard(get, [path]))) return;
      try {
        // Mirror of stageFile: restore both sides of a staged rename at once so
        // unstaging the new path doesn't leave the old path's deletion staged.
        await api.unstageFiles(summary.path, renamePaths(get().changes.staged, path) ?? [path]);
        if (
          await refreshIfCurrent(get, owner) &&
          fileSelectionIsCurrent(get, fileSelection)
        ) {
          await get().reselectFile(path, ChangeSource.Unstaged);
        }
      } catch (e) {
        toastWriteError(get, owner, e, () => get().unstageFile(path));
      }
    },

    // Folder roll-up: stage/unstage a whole directory's files at once (one git
    // invocation, one refresh). Unlike the single-file actions these don't move
    // the selection — a folder action shouldn't hijack which file is being viewed.
    stagePaths: async (paths) => {
      const { summary } = get();
      if (!summary || paths.length === 0) return;
      const owner = captureOwner(summary);
      const blocked = paths.map((p) => guardedPathMessage(get, p)).find(Boolean) ?? null;
      if (toastAdvancedGuard(blocked)) return;
      try {
        // Pull each rolled-up rename's old side in too, so a rename under this
        // folder stages as one rename instead of a half-staged pair (GL-127).
        await api.stageFiles(summary.path, withRenameCounterparts(get().changes.unstaged, paths));
        await refreshIfCurrent(get, owner);
      } catch (e) {
        toastWriteError(get, owner, e, () => get().stagePaths(paths));
      }
    },

    unstagePaths: async (paths) => {
      const { summary } = get();
      if (!summary || paths.length === 0) return;
      const owner = captureOwner(summary);
      if (toastAdvancedGuard(unstageGuard(get, paths))) return;
      try {
        // Symmetric to stagePaths: unstage each rolled-up rename's old side too.
        await api.unstageFiles(summary.path, withRenameCounterparts(get().changes.staged, paths));
        await refreshIfCurrent(get, owner);
      } catch (e) {
        toastWriteError(get, owner, e, () => get().unstagePaths(paths));
      }
    },

    applyHunk: async (path, staged, hunkIndex, expectedHeader, expectedBody) => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      const fileSelection = captureFileSelection(get);
      if (toastAdvancedGuard(patchGuard(get, path, staged))) return;
      try {
        await api.applyHunk(
          summary.path,
          path,
          staged,
          hunkIndex,
          expectedHeader,
          expectedBody,
        );
        await reselectAfterPatch(set, get, path, staged, owner, fileSelection);
      } catch (e) {
        toastWriteError(get, owner, e, () =>
          get().applyHunk(path, staged, hunkIndex, expectedHeader, expectedBody),
        );
      }
    },

    discardHunk: async (path, hunkIndex, expectedHeader, expectedBody) => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      const fileSelection = captureFileSelection(get);
      if (toastAdvancedGuard(guardedPathMessage(get, path))) return;
      try {
        await api.discardHunk(summary.path, path, hunkIndex, expectedHeader, expectedBody);
        await reselectAfterPatch(set, get, path, false, owner, fileSelection);
      } catch (e) {
        toastWriteError(get, owner, e, () =>
          get().discardHunk(path, hunkIndex, expectedHeader, expectedBody),
        );
      }
    },

    applyLine: async (path, staged, hunkIndex, lineIndex, line) => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      const fileSelection = captureFileSelection(get);
      if (toastAdvancedGuard(patchGuard(get, path, staged))) return;
      try {
        await api.applyLine(summary.path, {
          file: path,
          staged,
          hunkIndex,
          lineIndex,
          expectedKind: line.kind,
          expectedContent: line.content,
          expectedOldNo: line.oldNo ?? undefined,
          expectedNewNo: line.newNo ?? undefined,
        });
        await reselectAfterPatch(set, get, path, staged, owner, fileSelection);
      } catch (e) {
        toastWriteError(get, owner, e, () => get().applyLine(path, staged, hunkIndex, lineIndex, line));
      }
    },

    applyLineRange: async (path, staged, ranges) => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      const fileSelection = captureFileSelection(get);
      if (toastAdvancedGuard(patchGuard(get, path, staged))) return;
      try {
        await api.applyLineRange(summary.path, { file: path, staged, ranges });
        await reselectAfterPatch(set, get, path, staged, owner, fileSelection);
      } catch (e) {
        toastWriteError(get, owner, e, () => get().applyLineRange(path, staged, ranges));
      }
    },

    revertLineRange: async (path, ranges) => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      const fileSelection = captureFileSelection(get);
      if (toastAdvancedGuard(guardedPathMessage(get, path))) return;
      try {
        await api.revertLineRange(summary.path, { file: path, staged: false, ranges });
        await reselectAfterPatch(set, get, path, false, owner, fileSelection);
      } catch (e) {
        toastWriteError(get, owner, e, () => get().revertLineRange(path, ranges));
      }
    },

    stageAll: async () => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      const { changes } = get();
      if (toastAdvancedGuard(stageAllGuardMessage(changes))) return;
      try {
        await api.stageAll(summary.path);
        await refreshIfCurrent(get, owner);
      } catch (e) {
        toastWriteError(get, owner, e, () => get().stageAll());
      }
    },

    unstageAll: async () => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      const { changes } = get();
      if (toastAdvancedGuard(unstageAllGuardMessage(changes, !!get().operation))) return;
      try {
        await api.unstageAll(summary.path);
        await refreshIfCurrent(get, owner);
      } catch (e) {
        toastWriteError(get, owner, e, () => get().unstageAll());
      }
    },
  };
}
