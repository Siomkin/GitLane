// The review header's Edit button for the open file: what it does, and why it
// is disabled. Edit always works on the current working tree, whichever diff
// (commit, staged or unstaged) the file was opened from.

import { useTranslation } from "react-i18next";
import type { FileDiff } from "@/lib/api";
import { useIsRemoteRepo } from "@/hooks/useIsRemoteRepo";
import { useRepo } from "@/store/repo";
import { ChangeSource, type SelectedFile } from "@/store/repo/types";
import { useWorkingTreeFilePresence } from "./useWorkingTreeFilePresence";

export function useReviewEdit({
  selectedFile,
  fileDiff,
  enabled,
}: {
  selectedFile: SelectedFile | null;
  fileDiff: FileDiff | null;
  /** False while another view owns the file, so the disk isn't probed for it. */
  enabled: boolean;
}): { onEdit: (() => void) | undefined; disabledReason: string | null } {
  const { t } = useTranslation(["review", "errors", "changes"]);
  const repoPath = useRepo((state) => state.summary?.path ?? null);
  const changes = useRepo((state) => state.changes);
  const openRepoFile = useRepo((state) => state.openRepoFile);
  const openInlineDiffEdit = useRepo((state) => state.openInlineDiffEdit);
  const remote = useIsRemoteRepo();

  const path = selectedFile?.path ?? null;
  const unstagedEntry = changes.unstaged.find((f) => f.path === path);
  const stagedEntry = changes.staged.find((f) => f.path === path);
  // Committed diffs carry historical status, and a staged deletion can still
  // have a gitignored file recreated at the same path on disk. Probe the exact
  // working-tree path directly (8,000-byte binary-sniff cap) instead of
  // trusting historical diff status or the untracked/non-ignored file listing.
  const stagedDeletionWithoutUnstaged =
    selectedFile?.source === ChangeSource.Staged &&
    !unstagedEntry &&
    (stagedEntry?.status === "D" || (!stagedEntry && fileDiff?.status === "D"));
  const needsDiskProbe =
    enabled &&
    !!selectedFile &&
    !remote &&
    !fileDiff?.binary &&
    (selectedFile.source === ChangeSource.Commit || stagedDeletionWithoutUnstaged);
  const { status: diskPresence, verifyNow } = useWorkingTreeFilePresence(repoPath, path, changes, needsDiskProbe);

  const disabledReason = (): string | null => {
    if (remote) return t("errors:files.remoteReadOnly");
    if (needsDiskProbe) {
      // Wait for the probe, so a missing path never opens a read-error screen.
      switch (diskPresence) {
        case "checking":
          return t("review:include.editDisabledLoading");
        case "binary":
          return t("review:include.editDisabledBinary");
        case "missing":
          return t("review:include.editDisabledDeleted");
        case "error":
          return t("changes:repoFiles.readError");
        case "present":
          return null;
      }
    }
    const deleted = (unstagedEntry ?? fileDiff)?.status === "D";
    return deleted ? t("review:include.editDisabledDeleted") : null;
  };

  const edit = async ({ path: target, source }: SelectedFile) => {
    if (source === ChangeSource.Unstaged) return openInlineDiffEdit(target, "index");
    if (needsDiskProbe) {
      if ((await verifyNow()) !== "present") return;
      const current = useRepo.getState();
      if (current.summary?.path !== repoPath || current.selectedFile?.path !== target) return;
    }
    return openRepoFile(target, true);
  };

  return {
    onEdit: selectedFile && !fileDiff?.binary ? () => void edit(selectedFile) : undefined,
    disabledReason: disabledReason(),
  };
}
