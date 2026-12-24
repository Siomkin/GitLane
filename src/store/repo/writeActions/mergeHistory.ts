// Local merge Back/Forward clean-step write action and hard-reset preview
// bridge. Kept out of `history.ts` so that slice stays under the size ceiling.

import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import type { RepoGet, RepoState } from "@/store/repo/types";
import { unlessCheckingOut } from "./checkoutFeedback";
import { captureOwner, refreshIfCurrent, requireHeadOid } from "./shared";

export function createMergeHistoryActions(
  get: RepoGet,
): Pick<RepoState, "stepMergeHistory" | "previewMergeReset"> {
  return {
    stepMergeHistory: (targetOid, direction, confirmedState) =>
      unlessCheckingOut(get, async () => {
        const summary = get().summary;
        if (!summary) throw new Error(t("errors:repo.noRepository"));
        if (!summary.headBranch) {
          throw new Error(t("errors:repo.headNoCommitRefresh"));
        }
        const expectedHeadOid = requireHeadOid(summary, "merge");
        const owner = captureOwner(summary);
        const outcome = await api.stepMergeHistory(summary.path, {
          expectedBranch: summary.headBranch,
          expectedHeadOid,
          targetOid,
          direction,
          ...(confirmedState !== undefined ? { confirmedState } : {}),
        });
        if (outcome.status === "applied") {
          await refreshIfCurrent(get, owner);
        }
        return outcome;
      }),

    previewMergeReset: (targetOid, branch) => {
      const summary = get().summary;
      if (!summary) return Promise.reject(new Error(t("errors:repo.noRepository")));
      return api.previewReset(summary.path, targetOid, "hard", branch);
    },
  };
}
