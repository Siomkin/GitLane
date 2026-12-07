import { api } from "@/lib/api";
import { i18n, localized } from "@/lib/i18n";
import { validateBranchName } from "@/lib/refName";
import { WarningIcon } from "@/components/ui/icons";
import { type MenuItem } from "@/components/chrome/overlays/shared";
import { previewConfirm } from "@/components/chrome/overlays/menus/previewConfirm";
import { confirmLeasedForcePush } from "@/components/chrome/overlays/menus/forcePushConfirm";
import { resetSubmenu } from "@/components/chrome/overlays/menus/resetSubmenu";
import type { BranchMenuContext } from "./context";

// ---- reset: a first-level, danger-toned submenu — kept at the same depth as
// the commit menu's Reset, never buried inside the Danger zone group. ----
export function resetItems(ctx: BranchMenuContext): MenuItem[] {
  const { b, cur, tip, isCurrent, headOid, repoPath, requestConfirm, run, resetBranchTo } = ctx;

  const resetHeadPrecondition = { branch: cur, oid: headOid };
  const reset: MenuItem[] =
    tip && cur && !isCurrent
      ? [{
          label: i18n.t("navigation:menus.branch.resetBranchTo", { current: cur, target: b }),
          icon: <WarningIcon className="h-4 w-4" />,
          tone: "danger",
          submenu: resetSubmenu({
            title: localized("navigation:menus.branch.resetBranchToTitle", { current: cur, target: b }),
            branch: cur,
            oid: tip,
            repoPath,
            requestConfirm,
            run,
            headPrecondition: resetHeadPrecondition,
            resetBranchTo,
          }),
        }]
      : [];
  return reset;
}

const remoteDeleteWarning = (remote: string) =>
  localized("navigation:menus.branch.deleteOnRemoteWarning", { remote });

// ---- danger zone: the rarer branch-only destructive verbs (rename, force
// push, upstream, delete) — Reset lives above it, not inside. ----
export function dangerZoneItems(ctx: BranchMenuContext): MenuItem[] {
  const {
    b,
    tip,
    upstream,
    canForcePush,
    isLocal,
    repoPath,
    close,
    run,
    requestConfirm,
    requestPrompt,
    existingWorktree: existingWt,
    localDeleteMode,
    remoteDeleteTarget,
    openDeleteWorktree,
    renameBranchTo,
    forcePush,
    setUpstreamFor,
    openDeleteBranch,
    deleteRemoteBranch,
    upstreamDeleteTarget: alsoRemote,
  } = ctx;

  const danger: MenuItem[] = [];
  if (isLocal) {
    danger.push({ label: i18n.t("navigation:menus.branch.manageHeader"), header: true });
    danger.push({
      label: i18n.t("navigation:menus.branch.renameItem", { branch: b }),
      onClick: () =>
        requestPrompt({
          title: i18n.t("navigation:menus.branch.renameTitle", { branch: b }),
          placeholder: i18n.t("navigation:menus.branch.renamePlaceholder"),
          defaultValue: b,
          confirmLabel: i18n.t("navigation:menus.branch.renameConfirm"),
          validate: validateBranchName,
          onSubmit: (next) => { if (next !== b) void run(() => renameBranchTo(b, next)); },
        }),
    });
    if (canForcePush) {
      danger.push({
        label: i18n.t("navigation:menus.branch.forcePushLease"),
        onClick: () =>
          confirmLeasedForcePush({
            requestConfirm,
            repoPath,
            branch: b,
            forcePush,
            run,
          }),
      });
    }
  }
  if (isLocal) {
    // Set upstream is rare — tuck it down at the end, just above Delete.
    danger.push({
      label: upstream
        ? i18n.t("navigation:menus.branch.changeUpstream", { upstream })
        : i18n.t("navigation:menus.branch.setUpstream"),
      onClick: () =>
        requestPrompt({
          title: i18n.t("navigation:menus.branch.setUpstreamTitle", { branch: b }),
          message: i18n.t("navigation:menus.branch.setUpstreamMessage"),
          placeholder: i18n.t("navigation:menus.branch.setUpstreamPlaceholder"),
          defaultValue: upstream ?? `origin/${b}`,
          confirmLabel: i18n.t("navigation:menus.branch.setUpstreamConfirm"),
          onSubmit: (up) => void run(() => setUpstreamFor(b, up)),
        }),
    });
    if (localDeleteMode === "branch-and-worktree" && existingWt) {
      danger.push({
        label: i18n.t("navigation:menus.branch.deleteBranchAndWorktree", { branch: b }),
        danger: true,
        onClick: () => { close(); openDeleteWorktree({ branch: b, worktreePath: existingWt.path }); },
      });
    } else if (localDeleteMode === "blocked-main-worktree") {
      danger.push({
        label: i18n.t("navigation:menus.branch.deleteBranch", { branch: b }),
        disabled: true,
        disabledReason: i18n.t("navigation:menus.branch.mainWorktreeDeleteDisabled"),
      });
    } else if (localDeleteMode === "branch") {
      danger.push({
        label: i18n.t("navigation:menus.branch.deleteBranch", { branch: b }),
        danger: true,
        disabled: !repoPath,
        onClick: () => repoPath && openDeleteBranch({ branch: b, repoPath, alsoRemote }),
      });
    }
  }
  if (remoteDeleteTarget && tip) {
    const { remote, branch: remoteBranch } = remoteDeleteTarget;
    danger.push({
      label: i18n.t("navigation:menus.branch.deleteOnRemote", { branch: b }),
      danger: true,
      onClick: () =>
        void previewConfirm({
          requestConfirm,
          title: localized("navigation:menus.branch.deleteOnRemoteTitle", { branch: remoteBranch, remote }),
          message: remoteDeleteWarning(remote),
          confirmLabel: localized("navigation:menus.branch.deleteOnRemoteConfirm"),
          danger: true,
          preview: () =>
            repoPath
              ? api.previewDeleteRemoteBranch(repoPath, remote, remoteBranch)
              : Promise.reject(new Error(i18n.t("navigation:menus.common.noRepository"))),
          onConfirm: () => void run(() => deleteRemoteBranch(remote, remoteBranch, tip)),
        }),
    });
  }
  return danger;
}
