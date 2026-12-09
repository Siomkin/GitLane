// The drag-and-drop action menu builds its own panel rather than using
// `MenuPanel`, deliberately (GL-359): its rows aren't `MenuItem`s but drag-drop
// outcomes carrying a from/to pair, a fast-forward probe result and a verb-only
// row under a header that names both refs once (`action-menu/`). It shares what
// it can: `menuAction`, the confirm modules, and the shared reset mode block.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { localized } from "@/lib/i18n";
import { api, BranchKind, headStateOf } from "@/lib/api";
import {
  buildGraphActionSpecs,
  findOtherBranchWorktree,
  GraphTargetKind,
  type FastForwardMoves,
  type GraphActionKind,
} from "@/lib/graphActions";
import { remoteTrackingCheckoutCandidate } from "@/lib/remoteBranches";
import { worktreeName } from "@/lib/worktrees";
import { useDismiss } from "@/hooks/useDismiss";
import { useRepo } from "@/store/repo";
import { useUi, actionMenuOf } from "@/store/ui";
import { Backdrop, useBranchOp, useFittedMenuPosition } from "@/components/chrome/overlays/shared";
import { confirmCheckoutPrereq } from "./checkoutPrereq";
import { confirmRebase } from "./rebaseConfirm";
import { menuAction } from "./menuAction";
import { resetModeActions } from "./resetSubmenu";
import { DropActionRow, DropMenuHeader, DropResetModes } from "./action-menu";

export function ActionMenu() {
  const { t } = useTranslation("navigation");
  const menu = useUi(actionMenuOf);
  const close = useUi((s) => s.closeOverlays);
  const requestConfirm = useUi((s) => s.requestConfirm);
  const mergeInto = useRepo((s) => s.mergeInto);
  const fastForwardTo = useRepo((s) => s.fastForwardTo);
  const rebaseOnto = useRepo((s) => s.rebaseOnto);
  const checkoutRemoteBranch = useRepo((s) => s.checkoutRemoteBranch);
  const resetBranchTo = useRepo((s) => s.resetBranchTo);
  const repoPath = useRepo((s) => s.summary?.path ?? null);
  // Null when detached (or when no head resolves) — a detached HEAD always
  // makes the checkout a real branch switch, so the prerequisite confirm must
  // show. An unborn HEAD still names its branch, so it passes through like a
  // normal checkout.
  const headBranch = useRepo((s) => {
    const head = headStateOf(s.summary);
    return head.kind === "detached" || head.kind === "none" ? null : head.branch;
  });
  const headOid = useRepo((s) => s.summary?.headOid ?? null);
  const workdir = useRepo((s) => s.summary?.workdir ?? s.summary?.path ?? "");
  const worktrees = useRepo((s) => s.worktrees);
  const branches = useRepo((s) => s.branches);
  const run = useBranchOp();
  const panelRef = useRef<HTMLDivElement>(null);
  useDismiss(menu !== null, close, panelRef);

  const [ff, setFf] = useState<FastForwardMoves>({
    targetToSource: false,
    sourceToTarget: false,
  });
  // The reset verb expands in place into the soft/mixed/hard rows instead of
  // acting outright — the same three modes the right-click menus offer under
  // their Reset expander, so one verb never means "mixed only" (GL-695).
  const [resetOpen, setResetOpen] = useState(false);
  useEffect(() => {
    // A fresh drop opens collapsed — a leftover expansion must not leak into
    // a menu about a different ref pair. Kept separate from the fast-forward
    // probe effect so a background `branches` refresh does not collapse the
    // submenu while the user is choosing a mode.
    setResetOpen(false);
  }, [menu]);
  useEffect(() => {
    setFf({ targetToSource: false, sourceToTarget: false });
    if (!menu || !repoPath) return;
    let alive = true;
    const branchOid = (name: string, kind: BranchKind) =>
      branches.find((branch) => branch.name === name && branch.kind === kind)?.target ?? name;
    const sourceOid = branchOid(menu.from.name, menu.from.kind);
    const targetOid = menu.to.kind === GraphTargetKind.Commit
      ? menu.to.sha
      : branchOid(menu.to.name, menu.to.kind);
    Promise.all([
      // targetToSource (moving the drop target forward) is only ever offered for
      // a remote ref dropped on a local branch — a local source moves the source,
      // so its reverse direction is never read. Skip the probe otherwise.
      menu.to.kind === GraphTargetKind.Local && menu.from.kind === BranchKind.Remote
        ? api.canFastForward(repoPath, sourceOid, targetOid)
        : Promise.resolve(false),
      menu.from.kind === BranchKind.Local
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

  // Anchor at the drop point, then clamp on-screen once the panel is measured.
  // Expansion changes the height, so it joins the re-fit deps.
  const pos = useFittedMenuPosition(menu?.x ?? 0, menu?.y ?? 0, panelRef, [menu, ff, resetOpen]);

  if (!menu) return null;

  const { from, to } = menu;
  const remoteCheckout = from.kind === BranchKind.Remote
    ? remoteTrackingCheckoutCandidate(from.name, branches)
    : null;
  const sourceLocalName = remoteCheckout?.branch ?? null;

  const act = menuAction(close, run);

  // Reset moves one branch onto the other; which one is the reset's operand
  // follows the drag direction exactly as `buildGraphActionSpecs` derived the
  // verb rows. A commit/remote target is a fixed point, so the dragged branch
  // always moves; a local target is fed by the dragged local branch, or — when
  // a remote is dropped — the target moves onto the remote ref. Remote-tracking
  // targets are qualified to `refs/remotes/...` so a same-named tag cannot
  // shadow the dragged remote ref during `rev-parse`, while `targetLabel` keeps
  // the short display name.
  const resetOperand: { branch: string; target: string; targetLabel: string } =
    to.kind !== GraphTargetKind.Local
      ? {
          branch: from.name,
          target: to.kind === GraphTargetKind.Commit ? to.sha : `refs/remotes/${to.name}`,
          targetLabel: to.kind === GraphTargetKind.Commit ? to.shortSha : to.name,
        }
      : from.kind === BranchKind.Local
        ? { branch: from.name, target: to.name, targetLabel: to.name }
        : { branch: to.name, target: `refs/remotes/${from.name}`, targetLabel: from.name };

  // Expanded reset: the shared soft/mixed/hard rows (ADR 0004 — one reset
  // block; copy, order and confirm flow read exactly as the right-click
  // menus'). Reset checks out `branch` first when it isn't HEAD — soft/mixed
  // do so in the backend — so the one preview confirm covers both steps
  // (GL-217 — no stacked prerequisite popup). When `branch` IS HEAD, the dialog
  // omits the checkout step, so we capture `headPrecondition` (matching the
  // right-click menus) to abort with a stale-HEAD notice if HEAD switches
  // before confirm instead of silently checking out `branch`. Picking nothing
  // (Esc / clicking away) runs nothing.
  const resetNeedsCheckout = headBranch !== resetOperand.branch;
  const resetModes = resetOpen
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

  const handler = (kind: GraphActionKind): (() => void) => {
    // Read-only targets (a commit or a remote-tracking ref) can only receive the
    // dragged local branch — the source moves, the target never does. The rev is
    // a commit sha or the remote ref's name.
    if (to.kind !== GraphTargetKind.Local) {
      const rev = to.kind === GraphTargetKind.Commit ? to.sha : to.name;
      const revLabel = to.kind === GraphTargetKind.Commit ? to.shortSha : to.name;
      switch (kind) {
        case "fast-forward-source":
          return () => act(() => fastForwardTo(rev, from.name));
        case "rebase-source":
          return () =>
            confirmRebase({
              source: from.name,
              onto: revLabel,
              needsCheckout: headBranch !== from.name,
              requestConfirm,
              proceed: () =>
                act(() => rebaseOnto(from.name, rev)),
            });
        case "reset-source":
          // The verb row expands into the shared soft/mixed/hard rows instead
          // of acting outright; a mode pick runs the shared confirm.
          return () => setResetOpen((open) => !open);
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
        // `mergeInto` checks out the target branch when it isn't HEAD — the
        // same implicit prerequisite, so it gets the same approval gate.
        return () =>
          confirmCheckoutPrereq({
            headBranch,
            branch: to.name,
            operation: localized("navigation:menus.actionMenu.mergeOperation", { from: from.name, to: to.name }),
            confirmLabel: localized("navigation:menus.actionMenu.checkoutAndMerge"),
            requestConfirm,
            proceed: () => act(() => mergeInto(from.name, to.name)),
          });
      case "rebase-target":
        return () =>
          confirmRebase({
            source: to.name,
            onto: from.name,
            needsCheckout: headBranch !== to.name,
            requestConfirm,
            proceed: () =>
              act(() => rebaseOnto(to.name, from.name)),
          });
      case "rebase-source": {
        const source = from.kind === BranchKind.Remote ? sourceLocalName : from.name;
        if (!source) return () => {};
        // Only skip the checkout when the local counterpart already sits on the
        // dragged remote tip — otherwise rebase would replay a stale (merely
        // behind) or unrelated same-name local branch. `checkout_remote_branch`
        // classifies first: it fast-forwards a behind local and refuses to
        // switch on genuine divergence, so a diverged local is still not
        // fast-forwarded away.
        const localTarget = branches.find(
          (branch) => branch.kind === BranchKind.Local && branch.name === source,
        )?.target;
        const remoteTarget = branches.find(
          (branch) => branch.kind === BranchKind.Remote && branch.name === from.name,
        )?.target;
        const alreadyAligned = !!localTarget && localTarget === remoteTarget;
        return () =>
          confirmRebase({
            source,
            onto: to.name,
            needsCheckout: headBranch !== source,
            requestConfirm,
            proceed: () =>
              act(async () => {
                if (from.kind === BranchKind.Remote && remoteCheckout && !alreadyAligned) {
                  await checkoutRemoteBranch(remoteCheckout.remote, remoteCheckout.branch);
                }
                return rebaseOnto(source, to.name);
              }),
          });
      }
      case "reset-target":
      case "reset-source":
        return () => setResetOpen((open) => !open);
      default:
        return () => {};
    }
  };

  // The branch a checkout-based op must check out before running: merge/rebase/
  // reset all switch this working tree to the ref they mutate (merge via
  // `mergeInto`, rebase/reset via their explicit backend sources). Fast-forward
  // updates a branch in its owning worktree, or its ref when it has no owner,
  // so it does not need a checkout prerequisite here. `to`/`from` are only
  // local in the directions where these kinds are produced, matching the specs.
  const checkoutBranchFor = (kind: GraphActionKind): string | null => {
    switch (kind) {
      case "merge-target":
      case "rebase-target":
      case "reset-target":
        return to.kind === GraphTargetKind.Local ? to.name : null;
      case "rebase-source":
        return from.kind === BranchKind.Local ? from.name : sourceLocalName;
      case "reset-source":
        return from.kind === BranchKind.Local ? from.name : null;
      default:
        return null;
    }
  };

  const items = buildGraphActionSpecs(from, to, ff, sourceLocalName).map((spec) => {
    // Git refuses to check out a branch already checked out in another worktree,
    // so a checkout-based op would fail with a raw worktree error. Disable it up
    // front with the owning worktree named, mirroring BranchContextMenu. GL-103.
    const guarded = checkoutBranchFor(spec.kind);
    const heldElsewhere = guarded ? findOtherBranchWorktree(worktrees, guarded, workdir) : null;
    // Disambiguated name (parent/leaf on collisions) — matches the pill
    // tooltips and the navigator, where the raw leaf can name every agent
    // worktree identically.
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
        ? t("menus.actionMenu.heldInWorktreeFull", { branch: guarded ?? "", worktree: heldBy ?? "" })
        : null,
      expandable,
      expanded: expandable && resetOpen && !heldElsewhere,
    };
  });

  return (
    <>
      <Backdrop onClick={close} z={49} />
      <div
        ref={panelRef}
        role="menu"
        className="fixed z-50 w-[296px] overflow-y-auto rounded-xl p-1.5 border border-black/10 bg-white shadow-[0_18px_44px_-8px_rgba(0,0,0,0.42)] dark:border-white/10 dark:bg-neutral-800"
        style={{ left: pos.left, top: pos.top, maxHeight: pos.maxHeight, animation: "gp-pop .12s ease-out" }}
      >
        <DropMenuHeader
          from={{ name: from.name, kind: from.kind === BranchKind.Remote ? "remote" : "branch" }}
          to={
            to.kind === GraphTargetKind.Commit
              ? { name: to.shortSha, kind: "commit" }
              : { name: to.name, kind: to.kind === GraphTargetKind.Remote ? "remote" : "branch" }
          }
        />
        {items.map((item) => {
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
              <DropActionRow {...item} />
              {showResetModes && <DropResetModes modes={resetModes} />}
            </div>
          );
        })}
      </div>
    </>
  );
}
