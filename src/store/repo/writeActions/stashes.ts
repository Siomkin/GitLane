// Stash writes. Routine success is silent — `toastStashOutcome` only speaks up
// for recovered / partial-cleanup outcomes.

import { api } from "@/lib/api";
import { operationFileGuard, stashAllGuardMessage } from "@/lib/advancedRepoState";
import { t } from "@/lib/i18n";
import type { RepoGet, RepoState } from "@/store/repo/types";
import {
  captureOwner,
  guardedPathMessage,
  refreshIfCurrent,
  runMaybeConflict,
  runOp,
  toastAdvancedGuard,
  toastStashOutcome,
  toastWriteError,
} from "./shared";

export function createStashActions(
  get: RepoGet,
): Pick<
  RepoState,
  "applyStash" | "branchFromStash" | "dropStash" | "renameStash" | "stash" | "stashFile"
> {
  return {
    applyStash: (oid, pop, withIndex) =>
      runMaybeConflict(
        get,
        async (summary) => {
          if (pop) await api.stashPop(summary.path, summary.headBranch, summary.headOid, oid);
          else if (withIndex) {
            await api.stashApplyIndex(summary.path, summary.headBranch, summary.headOid, oid);
          } else {
            await api.stashApply(summary.path, summary.headBranch, summary.headOid, oid);
          }
          return pop ? t("errors:stashes.popped") : t("errors:stashes.applied");
        },
        t("errors:operation.unmerged"),
        { expectedKind: "unmerged" },
      ),

    branchFromStash: (oid, branch) =>
      runOp(get, async (summary) => {
        await api.stashBranch(summary.path, branch, oid);
        return t("errors:stashes.branched", { branch });
      }),

    dropStash: (oid) =>
      runOp(get, async (summary) => {
        await api.stashDrop(summary.path, oid);
        return t("errors:stashes.dropped");
      }),

    renameStash: (oid, message) =>
      runOp(get, async (summary) => {
        await api.stashRename(summary.path, oid, message);
        return t("errors:stashes.renamed");
      }),

    stashFile: async (path) => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      if (toastAdvancedGuard(operationFileGuard(get().operation, [path]) ?? guardedPathMessage(get, path))) return;
      try {
        const message = await api.stashPaths(
          summary.path,
          summary.headBranch,
          summary.headOid,
          [path],
        );
        await refreshIfCurrent(get, owner);
        toastStashOutcome(message);
      } catch (e) {
        toastWriteError(get, owner, e, () => get().stashFile(path));
      }
    },

    stash: async () => {
      const { summary } = get();
      if (!summary) return;
      const owner = captureOwner(summary);
      if (toastAdvancedGuard(stashAllGuardMessage(get().changes, !!get().operation))) return;
      try {
        const message = await api.stash(summary.path, summary.headBranch, summary.headOid);
        await refreshIfCurrent(get, owner);
        // Routine stash is silent; recovered / partial-cleanup messages still
        // toast so a split state isn't invisible.
        toastStashOutcome(message);
      } catch (e) {
        toastWriteError(get, owner, e, () => get().stash());
      }
    },
  };
}
