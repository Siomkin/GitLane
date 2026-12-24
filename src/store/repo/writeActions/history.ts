// History rewrites and grafts: merge, fast-forward, rebase, reset, cherry-pick,
// revert, squash. Everything here can stop on conflicts, so most run through
// `runMaybeConflict`.

import { api } from "@/lib/api";
import { commitIdentityFields } from "@/lib/api/git/capturedIdentity";
import { splitCommitMessage } from "@/lib/commitMessage";
import { t } from "@/lib/i18n";
import { mergeWasAlreadyUpToDate } from "@/lib/mergeOutcome";
import { isActiveWorktreePath } from "@/lib/worktrees";
import { useAccounts } from "@/store/accounts";
import { validateSquashRange } from "@/store/selection";
import type { RepoGet, RepoState } from "@/store/repo/types";
import {
  captureOwner,
  commitSetIsCurrent,
  localBranchOid,
  ownerIsCurrent,
  requireHeadOid,
  revisionSnapshot,
  runMaybeConflict,
  runOp,
} from "./shared";
import { unlessCheckingOut } from "./checkoutFeedback";
import { runOtherWorktreeRebase } from "./worktreeRebase";

/** Clear the commit selection an action ran on — only while the same repo
 * session and the same selected commit set are still current. */
function clearSelectionIfCurrent(
  get: RepoGet,
  owner: ReturnType<typeof captureOwner>,
  selectedCommits: RepoState["selectedCommits"],
): void {
  if (ownerIsCurrent(get, owner) && commitSetIsCurrent(get, selectedCommits)) {
    get().clearSelection();
  }
}

/** Cherry-pick or revert a batch of commits onto HEAD, then clear the selection
 * it came from (see {@link clearSelectionIfCurrent}). */
async function runBatchPick(
  get: RepoGet,
  shas: string[],
  call: typeof api.cherryPickMany,
  op: "cherryPick" | "revert",
): Promise<string> {
  if (shas.length === 0) throw new Error(t("errors:repo.noCommitsSelected"));
  const active = get().summary;
  if (!active) throw new Error(t("errors:repo.noRepository"));
  const owner = captureOwner(active);
  const selectedCommits = get().selectedCommits;
  const doneMsg =
    op === "cherryPick"
      ? t("errors:history.cherryPickedCount", { count: shas.length })
      : t("errors:history.revertedCount", { count: shas.length });
  const doingMsg =
    op === "cherryPick"
      ? t("errors:history.cherryPickingCount", { count: shas.length })
      : t("errors:history.revertingCount", { count: shas.length });
  const msg = await runMaybeConflict(
    get,
    async (summary) => {
      await call(summary.path, summary.headBranch, requireHeadOid(summary, op), shas);
      return doneMsg;
    },
    doingMsg,
  );
  clearSelectionIfCurrent(get, owner, selectedCommits);
  return msg;
}

export function createHistoryActions(
  get: RepoGet,
): Pick<
  RepoState,
  | "mergeInto"
  | "fastForwardTo"
  | "rebaseOnto"
  | "rebaseWorktree"
  | "fastForwardWorktree"
  | "resetBranchTo"
  | "cherryPickCommit"
  | "revertCommit"
  | "cherryPickMany"
  | "revertMany"
  | "squashSelection"
> {
  return {
    // Merge, rebase and reset switch this working tree, so they wait for a
    // running checkout instead of racing it.
    mergeInto: (from, to) =>
      unlessCheckingOut(get, () => runMaybeConflict(
        get,
        async (summary) => {
          const source = revisionSnapshot(get, from);
          const detachedDestination = to === "HEAD" && summary.headBranch === null;
          const destination = detachedDestination ? null : to;
          const destinationOid = detachedDestination
            ? requireHeadOid(summary, "merge")
            : localBranchOid(get, to);
          const output = await api.mergeBranch(
            summary.path,
            source.revision,
            source.oid,
            destination,
            destinationOid,
          );
          // Even under `--no-ff`, git exits 0 and creates nothing when `from`
          // is already reachable from HEAD (equal tips included) — the toast
          // must not claim a merge happened.
          return mergeWasAlreadyUpToDate(output)
            ? t("errors:history.alreadyUpToDate", { to, from })
            : t("errors:history.merged", { from, to });
        },
        t("errors:history.merging", { from, to }),
      )),

    // `from` is the rev to advance to; `to` is the branch being moved forward.
    // When `to` is the checked-out branch, fast-forward it in the working tree
    // (`merge --ff-only`). Otherwise move its ref in place without a disruptive
    // checkout — so e.g. advancing develop to origin/develop never yanks you off
    // the branch you're working on.
    fastForwardTo: (from, to) =>
      runOp(get, async (summary) => {
        const target = revisionSnapshot(get, from);
        await api.fastForwardBranch(summary.path, to, localBranchOid(get, to), target.oid);
        return t("errors:history.fastForwarded", { to, from });
      }),

    rebaseOnto: async (source, onto, expectedWorktree) => {
      const { summary: activeSummary } = get();
      if (expectedWorktree) {
        if (!activeSummary) throw new Error(t("errors:repo.noRepository"));
        const sourceOid = expectedWorktree.expectedSourceOid ?? localBranchOid(get, source);
        const targetOid = expectedWorktree.expectedOntoOid ?? revisionSnapshot(get, onto).oid;
        return runOtherWorktreeRebase(
          get,
          expectedWorktree.path,
          expectedWorktree.name,
          async (summary) => {
            await api.rebaseOnto(summary.path, source, sourceOid, targetOid, expectedWorktree.path);
            return t("errors:history.rebased", { source, onto });
          },
          t("errors:history.rebasing", { source, onto }),
        );
      }
      return unlessCheckingOut(get, () => runMaybeConflict(
        get,
        async (summary) => {
          const sourceSnapshot = source === "HEAD"
            ? revisionSnapshot(get, source)
            : { revision: source, oid: localBranchOid(get, source) };
          const target = revisionSnapshot(get, onto);
          await api.rebaseOnto(
            summary.path,
            sourceSnapshot.revision,
            sourceSnapshot.oid,
            target.oid,
          );
          return t("errors:history.rebased", { source, onto });
        },
        t("errors:history.rebasing", { source, onto }),
      ));
    },

    rebaseWorktree: async (worktreePath, targetName, expectedHeadOid, onto, expectedOntoOid) => {
      const { summary: activeSummary } = get();
      if (!activeSummary) throw new Error(t("errors:repo.noRepository"));
      const targetOid = expectedOntoOid ?? revisionSnapshot(get, onto).oid;
      if (isActiveWorktreePath(activeSummary, worktreePath)) {
        return unlessCheckingOut(get, () => runMaybeConflict(
          get,
          async (summary) => {
            await api.rebaseWorktree(summary.path, worktreePath, expectedHeadOid, targetOid);
            return t("errors:history.rebased", { source: targetName, onto });
          },
          t("errors:history.rebasing", { source: targetName, onto }),
        ));
      }
      return runOtherWorktreeRebase(
        get,
        worktreePath,
        targetName,
        async (summary) => {
          await api.rebaseWorktree(summary.path, worktreePath, expectedHeadOid, targetOid);
          return t("errors:history.rebased", { source: targetName, onto });
        },
        t("errors:history.rebasing", { source: targetName, onto }),
      );
    },

    fastForwardWorktree: (worktreePath, targetName, expectedHeadOid, target, expectedTargetOid) =>
      runOp(get, async (summary) => {
        const targetOid = expectedTargetOid ?? revisionSnapshot(get, target).oid;
        await api.fastForwardWorktree(summary.path, worktreePath, expectedHeadOid, targetOid);
        return t("errors:history.fastForwarded", { to: targetName, from: target });
      }),

    resetBranchTo: (source, target, mode, preview) =>
      unlessCheckingOut(get, () => runOp(get, async (summary) => {
        // Always pass the previewed tips — never live store OIDs that can drift
        // after the confirmation dialog opened and weaken the backend lease.
        if (!preview.targetOid) {
          throw new Error(t("errors:history.resetNeedsPreviewTarget"));
        }
        if (source !== null && !preview.expectedSourceOid) {
          throw new Error(t("errors:history.resetNeedsExpectedSource"));
        }
        if (mode === "hard" && !preview.expectedState) {
          throw new Error(t("errors:history.hardResetNeedsLease"));
        }
        await api.resetTo(summary.path, {
          source: source ?? undefined,
          expectedSourceOid: preview.expectedSourceOid ?? undefined,
          targetOid: preview.targetOid,
          mode,
          expectedState: preview.expectedState ?? undefined,
          expectedHeadBranch: preview.expectedHeadBranch ?? undefined,
          expectedHeadOid: preview.expectedHeadOid ?? undefined,
        });
        return t("errors:history.resetDone", { source: source ?? "HEAD", target });
      })),

    cherryPickCommit: (sha) =>
      runMaybeConflict(
        get,
        async (summary) => {
          await api.cherryPickMany(
            summary.path,
            summary.headBranch,
            requireHeadOid(summary, "cherryPick"),
            [sha],
          );
          return t("errors:history.cherryPickedSha", { short: sha.slice(0, 7) });
        },
        t("errors:history.cherryPickingSha", { short: sha.slice(0, 7) }),
      ),

    revertCommit: (sha) =>
      runMaybeConflict(
        get,
        async (summary) => {
          await api.revertMany(
            summary.path,
            summary.headBranch,
            requireHeadOid(summary, "revert"),
            [sha],
          );
          return t("errors:history.revertedSha", { short: sha.slice(0, 7) });
        },
        t("errors:history.revertingSha", { short: sha.slice(0, 7) }),
      ),

    cherryPickMany: (shas) => runBatchPick(get, shas, api.cherryPickMany, "cherryPick"),

    revertMany: (shas) => runBatchPick(get, shas, api.revertMany, "revert"),

    squashSelection: async (shas, message, target, onSquashed) => {
      const active = get().summary;
      if (!active) throw new Error(t("errors:repo.noRepository"));
      const owner = captureOwner(active);
      const selectedCommits = get().selectedCommits;
      let refreshed = false;
      const msg = await runOp(
        get,
        async (summary) => {
          if (target && summary.path !== target.repoPath) {
            throw new Error(t("errors:repo.repoChangedRefresh"));
          }
          const graph = get().graph;
          const { parent, newest, atTip } = validateSquashRange(
            target && graph ? { ...graph, head: target.oid } : graph, shas,
          );
          const expectedOid = target?.oid ?? requireHeadOid(summary, "squashCommits");
          const identity = useAccounts.getState().repoIdentity;
          const { summary: subject, description } = splitCommitMessage(message);
          const identityFields = commitIdentityFields(identity);
          // Below the tip the commits above the range have to be replayed onto
          // the replacement, which is a different write path entirely.
          await (target
            ? api.squashBranch(summary.path, {
                expectedBranch: target.branch,
                expectedOid: target.oid,
                newestOid: newest,
                parentOid: parent,
                summary: subject,
                description,
                ...identityFields,
              })
            : atTip
            ? api.squashCommits(summary.path, {
                expectedBranch: summary.headBranch ?? undefined,
                expectedOid,
                parentOid: parent,
                summary: subject,
                description,
                ...identityFields,
              })
            : api.squashRange(summary.path, {
                expectedBranch: summary.headBranch ?? undefined,
                expectedOid,
                newestOid: newest,
                parentOid: parent,
                summary: subject,
                description,
                ...identityFields,
              }));
          onSquashed?.();
          return t("errors:history.squashedCount", { count: shas.length });
        },
        // Squash preserves pre-staged work by restoring an index snapshot after
        // the commit (GL-307), so it can reject *after* the replacement commit
        // already landed. Refresh on error like the guarded discard does, or the
        // graph keeps showing the pre-squash range until the watcher catches up.
        {
          refreshOnError: true,
          onRefreshed: (ok) => {
            refreshed = ok;
          },
        },
      );
      clearSelectionIfCurrent(get, owner, selectedCommits);
      return {
        message: msg,
        refreshed: refreshed || !ownerIsCurrent(get, owner),
      };
    },
  };
}
