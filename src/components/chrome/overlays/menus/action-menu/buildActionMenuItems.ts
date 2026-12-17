import { BranchKind, type BranchInfo, type RepoSummary, type WorktreeInfo } from "@/lib/api";
import { localized } from "@/lib/i18n";
import {
  buildGraphActionSpecs,
  findOtherBranchWorktree,
  GraphTargetKind,
  type BranchDragRef,
  type FastForwardMoves,
  type GraphActionKind,
  type GraphActionSpec,
  type GraphDropTarget,
} from "@/lib/graphActions";
import { remoteTrackingCheckoutCandidate } from "@/lib/remoteBranches";
import { isActiveWorktreePath, worktreeName } from "@/lib/worktrees";
import type { ConfirmRequest } from "@/store/ui";
import { confirmCheckoutPrereq } from "@/components/chrome/overlays/menus/checkoutPrereq";
import { confirmRebase } from "@/components/chrome/overlays/menus/rebaseConfirm";

export interface ActionMenuItem extends GraphActionSpec {
  onClick: () => void;
  disabled: boolean;
  heldBy: string | null;
  disabledReason: string | null;
  expandable: boolean;
  expanded: boolean;
}

export interface BuildActionMenuItemsArgs {
  from: BranchDragRef;
  to: GraphDropTarget;
  ff: FastForwardMoves;
  resetOpen: boolean;
  summary: RepoSummary | null;
  headBranch: string | null;
  workdir: string;
  worktrees: WorktreeInfo[];
  branches: BranchInfo[];
  heldInWorktreeLabel: (branch: string, worktree: string) => string;
  requestConfirm: (request: ConfirmRequest) => void;
  act: (fn: () => Promise<string>) => void;
  toggleReset: () => void;
  mergeInto: (from: string, to: string) => Promise<string>;
  fastForwardTo: (from: string, to: string) => Promise<string>;
  rebaseOnto: (
    source: string,
    onto: string,
    expectedWorktree?: {
      path: string;
      name: string;
      expectedSourceOid?: string;
      expectedOntoOid?: string;
    },
  ) => Promise<string>;
  rebaseWorktree: (
    worktreePath: string,
    worktreeName: string,
    expectedHeadOid: string,
    onto: string,
    expectedOntoOid?: string,
  ) => Promise<string>;
  fastForwardWorktree: (
    worktreePath: string,
    worktreeName: string,
    expectedHeadOid: string,
    target: string,
    expectedTargetOid?: string,
  ) => Promise<string>;
  checkoutRemoteBranch: (remote: string, branch: string) => Promise<string>;
}

/** Resolve the reset operand for the drag direction (null for detached worktrees). */
export function resolveResetOperand(
  from: BranchDragRef,
  to: GraphDropTarget,
): { branch: string; target: string; targetLabel: string } | null {
  if (from.kind === "worktree") return null;
  if (to.kind !== GraphTargetKind.Local) {
    return {
      branch: from.name,
      target: to.kind === GraphTargetKind.Commit ? to.sha : `refs/remotes/${to.name}`,
      targetLabel: to.kind === GraphTargetKind.Commit ? to.shortSha : to.name,
    };
  }
  return from.kind === BranchKind.Local
    ? { branch: from.name, target: to.name, targetLabel: to.name }
    : { branch: to.name, target: `refs/remotes/${from.name}`, targetLabel: from.name };
}

function findOtherWorktreeInfo(
  worktrees: WorktreeInfo[],
  branch: string,
  workdir: string,
): { worktree: WorktreeInfo; name: string } | null {
  const held = findOtherBranchWorktree(worktrees, branch, workdir);
  if (!held) return null;
  const info = worktrees.find((w) => w.path === held.path);
  if (!info) return null;
  return { worktree: info, name: worktreeName(info, worktrees) };
}

/** Build the interactive drop-menu rows and their click handlers. */
export function buildActionMenuItems(args: BuildActionMenuItemsArgs): ActionMenuItem[] {
  const {
    from,
    to,
    ff,
    resetOpen,
    summary,
    headBranch,
    workdir,
    worktrees,
    branches,
    heldInWorktreeLabel,
    requestConfirm,
    act,
    toggleReset,
    mergeInto,
    fastForwardTo,
    rebaseOnto,
    rebaseWorktree,
    fastForwardWorktree,
    checkoutRemoteBranch,
  } = args;

  const resolveBranchOid = (name: string, kind: BranchKind): string | undefined =>
    branches.find((b) => b.kind === kind && b.name === name)?.target ?? undefined;
  const resolveDropTargetOid = (target: GraphDropTarget): string | undefined =>
    target.kind === GraphTargetKind.Commit
      ? target.sha
      : resolveBranchOid(target.name, target.kind);

  const remoteCheckout = from.kind === BranchKind.Remote
    ? remoteTrackingCheckoutCandidate(from.name, branches)
    : null;
  const sourceLocalName = remoteCheckout?.branch ?? null;
  const remoteCounterpartAligned = (() => {
    if (from.kind !== BranchKind.Remote || !sourceLocalName) return false;
    const localTarget = resolveBranchOid(sourceLocalName, BranchKind.Local);
    const remoteTarget = resolveBranchOid(from.name, BranchKind.Remote);
    return !!localTarget && localTarget === remoteTarget;
  })();

  const otherRebaseWorktree = (
    branch: string,
    expectedOntoOid?: string,
  ):
    | { path: string; name: string; expectedSourceOid?: string; expectedOntoOid?: string }
    | undefined => {
    const other = findOtherWorktreeInfo(worktrees, branch, workdir);
    if (!other || other.worktree.bare || other.worktree.prunable) return undefined;
    const expectedSourceOid =
      resolveBranchOid(branch, BranchKind.Local) ?? other.worktree.head ?? undefined;
    return {
      path: other.worktree.path,
      name: other.name,
      expectedSourceOid,
      ...(expectedOntoOid ? { expectedOntoOid } : {}),
    };
  };

  const handler = (kind: GraphActionKind): (() => void) => {
    if (from.kind === "worktree") {
      const rev = to.kind === GraphTargetKind.Commit ? to.sha : to.name;
      const revLabel = to.kind === GraphTargetKind.Commit ? to.shortSha : to.name;
      const targetOid = resolveDropTargetOid(to);
      const isActive = isActiveWorktreePath(summary, from.path);
      switch (kind) {
        case "fast-forward-source":
          return () =>
            act(() => fastForwardWorktree(from.path, from.name, from.headOid, rev, targetOid));
        case "rebase-source":
          return () =>
            confirmRebase({
              source: `HEAD (${from.headOid.slice(0, 7)})`,
              sourceKind: "commit",
              onto: revLabel,
              needsCheckout: false,
              isWorktree: true,
              worktreeName: isActive ? undefined : from.name,
              requestConfirm,
              proceed: () =>
                act(() => rebaseWorktree(from.path, from.name, from.headOid, rev, targetOid)),
            });
        default:
          return () => {};
      }
    }

    if (to.kind !== GraphTargetKind.Local) {
      const rev = to.kind === GraphTargetKind.Commit ? to.sha : to.name;
      const revLabel = to.kind === GraphTargetKind.Commit ? to.shortSha : to.name;
      switch (kind) {
        case "fast-forward-source":
          return () => act(() => fastForwardTo(rev, from.name));
        case "rebase-source": {
          const wt = otherRebaseWorktree(from.name, resolveDropTargetOid(to));
          return () =>
            confirmRebase({
              source: from.name,
              onto: revLabel,
              needsCheckout: !wt && headBranch !== from.name,
              worktreeName: wt?.name,
              requestConfirm,
              proceed: () => act(() => (wt ? rebaseOnto(from.name, rev, wt) : rebaseOnto(from.name, rev))),
            });
        }
        case "reset-source":
          return toggleReset;
        default:
          return () => {};
      }
    }

    switch (kind) {
      case "fast-forward-target":
        return () => act(() => fastForwardTo(from.name, to.name));
      case "fast-forward-source":
        return () => act(() => fastForwardTo(to.name, from.name));
      case "merge-target":
        return () =>
          confirmCheckoutPrereq({
            headBranch,
            branch: to.name,
            operation: localized("navigation:menus.actionMenu.mergeOperation", { from: from.name, to: to.name }),
            confirmLabel: localized("navigation:menus.actionMenu.checkoutAndMerge"),
            requestConfirm,
            proceed: () => act(() => mergeInto(from.name, to.name)),
          });
      case "rebase-target": {
        const wt = otherRebaseWorktree(to.name, resolveBranchOid(from.name, from.kind));
        return () =>
          confirmRebase({
            source: to.name,
            onto: from.name,
            needsCheckout: !wt && headBranch !== to.name,
            worktreeName: wt?.name,
            requestConfirm,
            proceed: () => act(() => (wt ? rebaseOnto(to.name, from.name, wt) : rebaseOnto(to.name, from.name))),
          });
      }
      case "rebase-source": {
        const source = from.kind === BranchKind.Remote ? sourceLocalName : from.name;
        if (!source) return () => {};
        const wt = otherRebaseWorktree(source, resolveDropTargetOid(to));
        return () =>
          confirmRebase({
            source,
            onto: to.name,
            needsCheckout: !wt && headBranch !== source,
            worktreeName: wt?.name,
            requestConfirm,
            proceed: () =>
              act(async () => {
                if (from.kind === BranchKind.Remote && remoteCheckout && !remoteCounterpartAligned) {
                  await checkoutRemoteBranch(remoteCheckout.remote, remoteCheckout.branch);
                }
                return wt ? rebaseOnto(source, to.name, wt) : rebaseOnto(source, to.name);
              }),
          });
      }
      case "reset-target":
      case "reset-source":
        return toggleReset;
      default:
        return () => {};
    }
  };

  // Branches held in another worktree still block Merge and Reset (which must
  // check out the branch here). Rebase delegates to a non-bare, non-prunable
  // owning worktree in place — except when a remote-counterpart rebase would
  // first need to check out a diverged/missing local branch here.
  const guardedBranchFor = (kind: GraphActionKind): string | null => {
    if (from.kind === "worktree") return null;
    switch (kind) {
      case "merge-target":
      case "reset-target":
        return to.kind === GraphTargetKind.Local ? to.name : null;
      case "reset-source":
        return from.kind === BranchKind.Local ? from.name : null;
      case "rebase-target": {
        if (to.kind !== GraphTargetKind.Local) return null;
        return otherRebaseWorktree(to.name) ? null : to.name;
      }
      case "rebase-source": {
        const source = from.kind === BranchKind.Local ? from.name : sourceLocalName;
        if (!source) return null;
        if (from.kind === BranchKind.Remote && !remoteCounterpartAligned) return source;
        return otherRebaseWorktree(source) ? null : source;
      }
      default:
        return null;
    }
  };

  return buildGraphActionSpecs(from, to, ff, sourceLocalName).map((spec) => {
    const guarded = guardedBranchFor(spec.kind);
    const heldElsewhere = guarded ? findOtherBranchWorktree(worktrees, guarded, workdir) : null;
    const heldByInfo = heldElsewhere
      ? worktrees.find((w) => w.path === heldElsewhere.path)
      : null;
    const heldBy = heldByInfo
      ? worktreeName(heldByInfo, worktrees)
      : heldElsewhere?.path ?? null;
    const expandable = spec.kind === "reset-source" || spec.kind === "reset-target";
    return {
      ...spec,
      onClick: handler(spec.kind),
      disabled: !!heldElsewhere,
      heldBy,
      disabledReason: heldElsewhere
        ? heldInWorktreeLabel(guarded ?? "", heldBy ?? "")
        : null,
      expandable,
      expanded: expandable && resetOpen && !heldElsewhere,
    };
  });
}
