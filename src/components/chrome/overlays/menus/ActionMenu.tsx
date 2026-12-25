// The drag-and-drop action menu builds its own panel rather than using
// `MenuPanel`, deliberately (GL-359): its rows aren't `MenuItem`s but drag-drop
// outcomes carrying a from/to pair, a fast-forward probe result and a verb-only
// row under a header that names both refs once (`action-menu/`). It shares what
// it can: `menuAction`, the confirm modules, and the shared reset mode block.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { localized } from "@/lib/i18n";
import { api, BranchKind, headStateOf } from "@/lib/api";
import { GraphTargetKind, type FastForwardMoves } from "@/lib/graphActions";
import { useRepo } from "@/store/repo";
import { useUi, actionMenuOf } from "@/store/ui";
import { useMergeConflictPreview } from "@/hooks/useMergeConflictPreview";
import { MergePreviewPill } from "@/components/chrome/merge-preview";
import { useBranchOp } from "@/components/chrome/overlays/shared";
import { PointMenu } from "@/components/ui/PointMenu";
import { menuAction } from "./menuAction";
import { resetModeActions } from "./resetSubmenu";
import {
  buildActionMenuItems,
  DropActionRow,
  DropMenuHeader,
  DropResetModes,
  MergeConflictPreviewPanel,
  resolveResetOperand,
} from "./action-menu";

export function ActionMenu() {
  const { t } = useTranslation("navigation");
  const menu = useUi(actionMenuOf);
  const close = useUi((s) => s.closeOverlays);
  const requestConfirm = useUi((s) => s.requestConfirm);
  const mergeInto = useRepo((s) => s.mergeInto);
  const fastForwardTo = useRepo((s) => s.fastForwardTo);
  const rebaseOnto = useRepo((s) => s.rebaseOnto);
  const rebaseWorktree = useRepo((s) => s.rebaseWorktree);
  const fastForwardWorktree = useRepo((s) => s.fastForwardWorktree);
  const checkoutRemoteBranch = useRepo((s) => s.checkoutRemoteBranch);
  const resetBranchTo = useRepo((s) => s.resetBranchTo);
  const summary = useRepo((s) => s.summary);
  const repoPath = summary?.path ?? null;
  const headBranch = useRepo((s) => {
    const head = headStateOf(s.summary);
    return head.kind === "detached" || head.kind === "none" ? null : head.branch;
  });
  const headOid = summary?.headOid ?? null;
  const workdir = summary?.workdir ?? summary?.path ?? "";
  const worktrees = useRepo((s) => s.worktrees);
  const branches = useRepo((s) => s.branches);
  const run = useBranchOp();

  const [ff, setFf] = useState<FastForwardMoves>({
    targetToSource: false,
    sourceToTarget: false,
  });
  // Held as the menu it was expanded for, so a new menu always starts collapsed.
  const [resetOpenFor, setResetOpenFor] = useState<typeof menu>(null);
  const resetOpen = menu !== null && resetOpenFor === menu;

  useEffect(() => {
    setFf({ targetToSource: false, sourceToTarget: false });
    if (!menu || !repoPath) return;
    let alive = true;
    const branchOid = (name: string, kind: BranchKind) =>
      branches.find((branch) => branch.name === name && branch.kind === kind)?.target ?? name;
    const sourceOid = menu.from.kind === "worktree"
      ? menu.from.headOid
      : branchOid(menu.from.name, menu.from.kind);
    const targetOid = menu.to.kind === GraphTargetKind.Commit
      ? menu.to.sha
      : branchOid(menu.to.name, menu.to.kind);
    Promise.all([
      menu.to.kind === GraphTargetKind.Local && menu.from.kind === BranchKind.Remote
        ? api.canFastForward(repoPath, sourceOid, targetOid)
        : Promise.resolve(false),
      menu.from.kind === BranchKind.Local || menu.from.kind === "worktree"
        ? api.canFastForward(repoPath, targetOid, sourceOid)
        : Promise.resolve(false),
    ])
      .then(([targetToSource, sourceToTarget]) => {
        if (alive) setFf({ targetToSource, sourceToTarget });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [branches, menu, repoPath]);

  // Only a branch dropped on a local branch offers Merge.
  const tipOf = (name: string, kind: BranchKind) =>
    branches.find((branch) => branch.name === name && branch.kind === kind)?.target ?? null;
  const mergePreview = useMergeConflictPreview(
    repoPath,
    menu?.to.kind === GraphTargetKind.Local ? tipOf(menu.to.name, BranchKind.Local) : null,
    menu && menu.from.kind !== "worktree" ? tipOf(menu.from.name, menu.from.kind) : null,
  );

  if (!menu) return null;

  const { from, to } = menu;
  const act = menuAction(close, run);
  const resetOperand = resolveResetOperand(from, to);
  const resetNeedsCheckout = resetOperand ? headBranch !== resetOperand.branch : false;
  const resetModes = resetOpen && resetOperand
    ? resetModeActions({
        title: localized("navigation:menus.branch.resetBranchToTitle", {
          current: resetOperand.branch,
          target: resetOperand.targetLabel,
        }),
        branch: resetOperand.branch,
        oid: resetOperand.target,
        repoPath,
        requestConfirm,
        run,
        headPrecondition: resetNeedsCheckout ? undefined : { branch: headBranch, oid: headOid },
        facts: resetNeedsCheckout
          ? [
              { label: localized("navigation:menus.actionMenu.factStepCheckout"), value: resetOperand.branch, kind: "ref" },
              { label: localized("navigation:menus.actionMenu.factStepResetTo"), value: resetOperand.targetLabel, kind: "ref" },
            ]
          : undefined,
        hardDisabledReason: resetNeedsCheckout
          ? t("menus.actionMenu.hardResetRequiresCheckout", { branch: resetOperand.branch })
          : null,
        resetBranchTo,
      })
    : null;

  const items = buildActionMenuItems({
    from,
    to,
    ff,
    resetOpen,
    summary,
    headBranch,
    workdir,
    worktrees,
    branches,
    heldInWorktreeLabel: (branch, worktree) =>
      t("menus.actionMenu.heldInWorktreeFull", { branch, worktree }),
    requestConfirm,
    act,
    toggleReset: () => setResetOpenFor(resetOpen ? null : menu),
    mergeInto,
    fastForwardTo,
    rebaseOnto,
    rebaseWorktree,
    fastForwardWorktree,
    checkoutRemoteBranch,
  });

  const fromChipKind =
    from.kind === "worktree"
      ? "worktree"
      : from.kind === BranchKind.Remote
        ? "remote"
        : "branch";

  return (
    <PointMenu x={menu.x} y={menu.y} onClose={close} className="w-[296px] p-1.5">
      <DropMenuHeader
        from={{ name: from.name, kind: fromChipKind }}
        to={
          to.kind === GraphTargetKind.Commit
            ? { name: to.shortSha, kind: "commit" }
            : { name: to.name, kind: to.kind === GraphTargetKind.Remote ? "remote" : "branch" }
        }
      />
      {items.map((item) => {
        const preview = item.kind === "merge-target" ? mergePreview : null;
        const showResetModes = item.expanded && !item.disabled && !!resetModes;
        return (
          <div
            key={item.kind}
            className={
              showResetModes
                ? "overflow-hidden rounded-lg border border-black/5 bg-black/[0.025] dark:border-white/5 dark:bg-white/[0.03]"
                : undefined
            }
          >
            <DropActionRow {...item} badge={preview && <MergePreviewPill preview={preview} />} />
            {preview && <MergeConflictPreviewPanel preview={preview} />}
            {showResetModes && <DropResetModes modes={resetModes} />}
          </div>
        );
      })}
    </PointMenu>
  );
}
