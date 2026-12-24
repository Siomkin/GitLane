// The user's ways out of the file editor, each asking before it drops a dirty
// draft. UI calls these; the store's own callers (a vanished repo, reselecting
// after a load) use the raw actions, because nobody chose to leave.

import {
  activeCommittedFilePath,
  activeRepoFilePath,
  activeWorkingFilePath,
  centerViewInputOf,
  deriveCenterView,
} from "./centerView";
import { useRepo } from "./repo";
import { ChangeSource, type RepoState, type WorkingChangeSource } from "./repo/types";
import { useUi } from "./ui";

type ExitAction =
  | "selectFile"
  | "selectCommitMulti"
  | "selectWip"
  | "returnToGraph"
  | "revealCommit"
  | "revealStash"
  | "openCompare"
  | "openFileHistory"
  | "loadRepo"
  | "closeRepo";

/** Async only so callers can await a clean-state exit; the guard itself runs
 * synchronously, so `loadRepo` still claims its open intent before this yields. */
const guarded =
  <K extends ExitAction>(action: K) =>
  async (...args: Parameters<RepoState[K]>): Promise<void> => {
    const state = useRepo.getState();
    const exit = state[action] as (...exitArgs: Parameters<RepoState[K]>) => unknown;
    await state.guardDirtyFileView(() => exit(...args));
  };

export const selectFileGuarded = guarded("selectFile");
export const selectCommitMultiGuarded = guarded("selectCommitMulti");
/** Select the WIP node through the dirty-draft guard. Optional `onProceed`
 * runs only if the exit is confirmed (or no draft is dirty), so UI state like
 * panel expansion never mutates when the user cancels. */
export const selectWipGuarded = async (onProceed?: () => void): Promise<void> => {
  const state = useRepo.getState();
  await state.guardDirtyFileView(() => {
    useRepo.getState().selectWip();
    onProceed?.();
  });
};
export const returnToGraphGuarded = guarded("returnToGraph");
export const revealCommitGuarded = guarded("revealCommit");
export const revealStashGuarded = guarded("revealStash");
export const openCompareGuarded = guarded("openCompare");
export const openFileHistoryGuarded = guarded("openFileHistory");
export const loadRepoGuarded = guarded("loadRepo");

const closeActiveRepo = guarded("closeRepo");

/** Only the active tab holds the editor, so a background tab closes unprompted. */
export const closeRepoGuarded = (path: string): Promise<void> =>
  useRepo.getState().summary?.path === path
    ? closeActiveRepo(path)
    : useRepo.getState().closeRepo(path);

const currentCenterView = () =>
  deriveCenterView(centerViewInputOf(useRepo.getState(), useUi.getState()));

/** Toggle a committed file row: closes the diff if that file currently owns
 * `"review-commit"`, otherwise opens it through the dirty-draft guard. */
export const toggleCommitFileGuarded = async (path: string): Promise<void> => {
  const repo = useRepo.getState();
  if (activeCommittedFilePath(currentCenterView(), repo.selectedFile) === path) {
    await repo.guardDirtyFileView(() => useRepo.getState().clearSelectedFile());
    return;
  }
  await selectFileGuarded(path, ChangeSource.Commit);
};

/** Toggle a working-tree file row: closes the review back to the graph if
 * that file currently owns `"review"` (matching path only when `singleRowMode`
 * is true — Include view and Staging-area `Tracked & Untracked` grouping — or
 * both path and bucket in default `Staged & Unstaged` grouping), otherwise
 * opens its diff and switches to the Changes tab. */
export const toggleWorkingFileGuarded = async (
  path: string,
  source: WorkingChangeSource,
  singleRowMode: boolean,
  onOpenChanges: () => void,
): Promise<void> => {
  const repo = useRepo.getState();
  if (
    activeWorkingFilePath(
      currentCenterView(),
      repo.selectedFile,
      singleRowMode ? undefined : source,
    ) === path
  ) {
    await returnToGraphGuarded();
    return;
  }
  await repo.guardDirtyFileView(() => {
    void useRepo.getState().selectFile(path, source);
    onOpenChanges();
  });
};

/** Toggle a repository file row in the Files tab: closes the standalone file
 * viewer if that same path + worktree/commit context currently owns `"file"`,
 * otherwise opens it through the dirty-draft guard. */
export const toggleRepoFileGuarded = async (
  path: string,
  commitOid: string | null,
): Promise<void> => {
  const repo = useRepo.getState();
  if (activeRepoFilePath(currentCenterView(), repo.fileView, commitOid) === path) {
    await repo.guardDirtyFileView(() => useRepo.getState().closeRepoFile());
    return;
  }
  repo.requestOpenRepoFile(path, commitOid ?? undefined);
};
