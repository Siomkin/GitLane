// Working-tree file operations that aren't index writes: discarding, ignoring,
// untracking, restoring from a commit, and the OS hand-offs (reveal, open,
// difftool).

import { api, toCommandError } from "@/lib/api";
import { discardAllGuardMessage, operationFileGuard } from "@/lib/advancedRepoState";
import { t } from "@/lib/i18n";
import { useExternalEditors } from "@/store/externalEditors";
import { useNotifications } from "@/store/notifications";
import { useUi } from "@/store/ui";
import { ChangeSource, type RepoGet, type RepoState } from "@/store/repo/types";
import {
  captureFileSelection,
  captureOwner,
  fileSelectionIsCurrent,
  guardedPathMessage,
  ownerIsCurrent,
  refreshIfCurrent,
  runOp,
  toastAdvancedGuard,
  toastWriteError,
} from "./shared";

export function createFileActions(
  get: RepoGet,
): Pick<
  RepoState,
  | "previewDiscardFile"
  | "discardFile"
  | "discardAll"
  | "appendIgnorePattern"
  | "revealInFileManager"
  | "openPathDefault"
  | "openPathInEditor"
  | "openPathDifftool"
  | "stopTracking"
  | "worktreeDiffersFromCommit"
  | "commitPathIsRestorable"
  | "restorePathFromCommit"
> {
  return {
    discardAll: (preview) => {
      const state = get();
      const guard = discardAllGuardMessage(state.changes, state.summary?.unborn === true, !!state.operation);
      if (guard) return Promise.reject(new Error(guard));
      return runOp(
        get,
        async (summary) =>
          api.discardAll(
            summary.path,
            preview.expectedState,
            preview.expectedHeadBranch,
            preview.expectedHeadOid,
          ),
        // Untracked cleanup happens before the tracked reset. If that second
        // phase fails, the backend rejects after changing the worktree; refresh
        // on every guarded discard error so both partial failures and stale
        // preconditions leave the UI truthful while preserving the error text.
        // A stale lease is itself evidence that repository state drifted, so the
        // extra read is useful reconciliation rather than merely error cleanup.
        { refreshOnError: true },
      );
    },

    previewDiscardFile: (repoPath, path, previousPath, staged) => {
      if (get().summary?.path !== repoPath) {
        return Promise.reject(new Error(t("errors:repo.repoChangedPreviewDiscard")));
      }
      return api.previewDiscardFile(repoPath, path, previousPath, staged);
    },

    discardFile: async (repoPath, path, previousPath, staged, expectedState) => {
      const { summary } = get();
      if (!summary || summary.path !== repoPath) return;
      const owner = captureOwner(summary);
      const fileSelection = captureFileSelection(get);
      if (toastAdvancedGuard((staged ? operationFileGuard(get().operation, [path]) : null) ?? guardedPathMessage(get, path))) return;
      try {
        await api.discardFile(
          repoPath,
          path,
          previousPath,
          staged,
          expectedState,
        );
        // The write belongs to the repo captured by the confirmation. If the
        // user switched tabs while it was in flight, its completion must not
        // refresh or reselect a same-named path in the newly active repo.
        if (!ownerIsCurrent(get, owner)) {
          return;
        }
        const refreshed = await refreshIfCurrent(get, owner);
        if (!refreshed || !ownerIsCurrent(get, owner)) {
          return;
        }
        // The discarded view is now empty. `refresh` drops the selection when the
        // path leaves both buckets; but a partially-staged file can survive in the
        // other bucket with a now-stale `source` — re-point the diff at it so the
        // pane never shows an empty diff for a file that still has changes.
        const { selectedFile, changes } = get();
        if (
          fileSelectionIsCurrent(get, fileSelection) &&
          selectedFile &&
          selectedFile.source !== ChangeSource.Commit &&
          selectedFile.path === path
        ) {
          if (changes.unstaged.some((f) => f.path === path)) await get().reselectFile(path, ChangeSource.Unstaged);
          else if (changes.staged.some((f) => f.path === path)) await get().reselectFile(path, ChangeSource.Staged);
        }
      } catch (e) {
        if (ownerIsCurrent(get, owner)) {
          toastWriteError(get, owner, e, () =>
            get().discardFile(repoPath, path, previousPath, staged, expectedState),
          );
        }
      }
    },

    appendIgnorePattern: async (pattern, local = false) => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      try {
        await api.appendIgnorePattern(summary.path, pattern, local);
        if (!ownerIsCurrent(get, owner)) {
          return;
        }
        await refreshIfCurrent(get, owner);
      } catch (e) {
        if (ownerIsCurrent(get, owner)) {
          useUi.getState().showToast(e, "error");
        }
      }
    },

    revealInFileManager: async (path) => {
      const { summary } = get();
      if (!summary) return;
      try {
        await api.revealInFileManager(summary.path, path);
      } catch (e) {
        useUi.getState().showToast(e, "error");
      }
    },

    openPathDefault: async (path) => {
      const { summary } = get();
      if (!summary) return;
      try {
        await api.openPathDefault(summary.path, path);
      } catch (e) {
        useUi.getState().showToast(e, "error");
      }
    },

    openPathInEditor: async (file, editorId, line) => {
      const { summary } = get();
      if (!summary) return;
      try {
        await api.openPathInEditor(summary.path, file, editorId, line);
        useExternalEditors.getState().recordLastUsed(editorId);
      } catch (e) {
        useNotifications.getState().notify({
          kind: "error",
          title: t("errors:files.openInEditorFailed"),
          body: toCommandError(e).message,
          actions: [
            {
              label: t("errors:toasts.openSettings"),
              onClick: () => useUi.getState().openSettings("editors"),
            },
          ],
        });
      }
    },

    openPathDifftool: async (path) => {
      const { summary } = get();
      if (!summary) return;
      try {
        await api.openPathDifftool(summary.path, path);
      } catch (e) {
        useUi.getState().showToast(e, "error");
      }
    },

    stopTracking: async (path) => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      if (toastAdvancedGuard(guardedPathMessage(get, path))) return;
      try {
        await api.stopTracking(summary.path, path);
        if (!ownerIsCurrent(get, owner)) {
          return;
        }
        await refreshIfCurrent(get, owner);
      } catch (e) {
        if (ownerIsCurrent(get, owner)) {
          toastWriteError(get, owner, e, () => get().stopTracking(path));
        }
      }
    },

    worktreeDiffersFromCommit: async (commitOid, path) => {
      const { summary } = get();
      if (!summary) throw new Error(t("errors:repo.noRepository"));
      return api.worktreeDiffersFromCommit(summary.path, commitOid, path);
    },

    commitPathIsRestorable: async (commitOid, path) => {
      const { summary } = get();
      if (!summary) return false;
      return api.commitPathIsRestorable(summary.path, commitOid, path);
    },

    restorePathFromCommit: async (commitOid, path) => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      try {
        await api.restorePathFromCommit(summary.path, commitOid, path);
        if (!ownerIsCurrent(get, owner)) {
          return;
        }
        await refreshIfCurrent(get, owner);
      } catch (e) {
        if (ownerIsCurrent(get, owner)) {
          toastWriteError(get, owner, e, () => get().restorePathFromCommit(commitOid, path));
        }
      }
    },
  };
}
