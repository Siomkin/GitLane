// Cross-worktree rebase conflict handling: when a rebase runs inside another
// (non-active) worktree and pauses on conflicts, keep the active tab in place,
// refresh the graph, and open the conflict prompt naming the paused worktree.

import { api, toCommandError, type RepoSummary } from "@/lib/api";
import { t } from "@/lib/i18n";
import type { RepoGet } from "@/store/repo/types";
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
  // Distinguish a clean worktree, a pre-existing rebase, and an unknown state
  // (transient pre-check failure): an unknown state only falls through to the
  // conflict prompt when the backend error itself carries `kind: "conflict"`,
  // while pre-flight active-operation refusals arrive as `staleLease` above.
  let precheck: "none" | "rebase" | "unknown" = "unknown";
  try {
    const before = await api.operationStatus(targetWorktreePath);
    precheck = before.kind === "rebase" ? "rebase" : "none";
  } catch {
    // Leave as "unknown"; backend still enforces active-operation checks under the lock.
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
    const commandError = toCommandError(e);
    if (commandError.kind === "staleLease") {
      await refreshSettled(get, owner);
      throw e;
    }
    await refreshIfCurrent(get, owner);
    const mayProbeConflict =
      precheck === "none" || (precheck === "unknown" && commandError.kind === "conflict");
    if (mayProbeConflict) {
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
