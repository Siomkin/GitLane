// Cross-worktree rebase conflict handling: when a rebase runs inside another
// (non-active) worktree and pauses on conflicts, keep the active tab in place,
// refresh the graph, and open the conflict prompt naming the paused worktree.

import { api, toCommandError, type RepoSummary } from "@/lib/api";
import { t } from "@/lib/i18n";
import type { RepoGet } from "@/store/repoTypes";
import { useUi } from "@/store/ui";
import { captureOwner, ownerIsCurrent, refreshIfCurrent, refreshSettled } from "./shared";

export async function runOtherWorktreeRebase(
  get: RepoGet,
  targetWorktreePath: string,
  targetWorktreeName: string,
  body: (summary: RepoSummary) => Promise<string>,
  inProgressLabel: string,
): Promise<string> {
  const { summary } = get();
  if (!summary) throw new Error(t("errors:repo.noRepository"));
  const owner = captureOwner(summary);
  // Fail closed: only treat a post-error rebase state as newly caused by this
  // call when the pre-check succeeded and confirmed no rebase was already live.
  let hadRebase = true;
  try {
    const before = await api.operationStatus(targetWorktreePath);
    hadRebase = before.kind === "rebase";
  } catch {
    // Keep hadRebase = true so a transient probe failure cannot mask a refusal as a conflict.
  }
  if (!ownerIsCurrent(get, owner)) {
    throw new Error(t("errors:repo.repoChangedRefresh"));
  }
  try {
    const message = await body(summary);
    await refreshIfCurrent(get, owner);
    return message;
  } catch (e) {
    if (!ownerIsCurrent(get, owner)) throw e;
    if (toCommandError(e).kind === "staleLease") {
      await refreshSettled(get, owner);
      throw e;
    }
    await refreshIfCurrent(get, owner);
    if (!hadRebase) {
      try {
        const after = await api.operationStatus(targetWorktreePath);
        if (after.kind === "rebase" && ownerIsCurrent(get, owner)) {
          useUi.getState().openWorktreeConflictDialog({
            path: targetWorktreePath,
            name: targetWorktreeName,
          });
          return t("errors:repo.resolveConflictsToContinue", { label: inProgressLabel });
        }
      } catch {
        // Probing failed — surface the real git error below.
      }
    }
    throw e;
  }
}
