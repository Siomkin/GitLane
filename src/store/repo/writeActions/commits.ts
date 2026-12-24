// Committing: the staged-only commit, the message amend, and the two
// agent-draft hand-offs. Each pins the repo's bound identity so global
// git-config changes by other tools can never leak into a GitLane commit.

import { api } from "@/lib/api";
import { commitIdentityFields } from "@/lib/api/git/capturedIdentity";
import { fileWriteGuard, findGuardedFile } from "@/lib/advancedRepoState";
import { splitCommitMessage } from "@/lib/commitMessage";
import { t } from "@/lib/i18n";
import { useAccounts } from "@/store/accounts";
import type { RepoGet, RepoSet, RepoState } from "@/store/repo/types";
import {
  captureFileSelection,
  captureOwner,
  fileSelectionIsCurrent,
  refreshIfCurrent,
  runOp,
  toastAdvancedGuard,
  toastWriteError,
} from "./shared";

export function createCommitActions(
  set: RepoSet,
  get: RepoGet,
): Pick<
  RepoState,
  | "amendHeadMessage"
  | "commitSelected"
  | "acpPrompt"
  | "acpCancel"
  | "diffPatch"
> {
  return {
    acpPrompt: async (agentCommand, repoPath, model, config, prompt, runId) =>
      api.acpPrompt(agentCommand, repoPath, model, config, prompt, runId),

    acpCancel: async (runId) => api.acpCancel(runId),

    diffPatch: async (repoPath, base, head, maxBytes) => api.diffPatch(repoPath, base, head, maxBytes),

    amendHeadMessage: (summaryText, description) =>
      runOp(get, async (summary) => {
        const identity = useAccounts.getState().repoIdentity;
        await api.commit(summary.path, {
          expectedBranch: summary.headBranch ?? undefined,
          expectedOid: summary.headOid ?? undefined,
          summary: summaryText,
          description,
          amend: true,
          ...commitIdentityFields(identity),
        });
        return t("errors:commits.updatedMessage");
      }),

    commitSelected: async (message, amend = false) => {
      const { summary } = get();
      if (!summary) return false;
      const owner = captureOwner(summary);
      const fileSelection = captureFileSelection(get);
      const { changes } = get();
      if (toastAdvancedGuard(fileWriteGuard(findGuardedFile(changes.staged, changes), changes))) {
        return false;
      }
      const identity = useAccounts.getState().repoIdentity;
      try {
        const { summary: subject, description } = splitCommitMessage(message);
        await api.commit(summary.path, {
          expectedBranch: summary.headBranch ?? undefined,
          expectedOid: summary.headOid ?? undefined,
          summary: subject,
          description,
          amend,
          ...commitIdentityFields(identity),
        });
        if (
          await refreshIfCurrent(get, owner) &&
          fileSelectionIsCurrent(get, fileSelection)
        ) {
          set({ selectedFile: null, fileDiff: null, wipSelected: false });
        }
        return true;
      } catch (e) {
        toastWriteError(get, owner, e, async () => {
          await get().commitSelected(message, amend);
        });
        return false;
      }
    },
  };
}
