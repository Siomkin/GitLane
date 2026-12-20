import {
  publishUsesConfiguredUpstream,
  resolveDefaultPublishTarget,
} from "@/lib/branchSync";
import { i18n } from "@/lib/i18n";
import { ShortcutId } from "@/lib/shortcuts";
import {
  CheckIcon,
  FolderIcon,
  HashIcon,
  PullIcon,
  PullRequestIcon,
  PushIcon,
} from "@/components/ui/icons";
import { type MenuItem } from "@/components/chrome/overlays/shared";
import type { BranchMenuContext } from "./context";

// ---- everyday actions (lead the menu) ----
export function quickActionItems(ctx: BranchMenuContext): MenuItem[] {
  const {
    b,
    act,
    close,
    run,
    requestPrompt,
    branches,
    info,
    upstream,
    needsPublishPrompt,
    isCurrent,
    isLocal,
    isRemote,
    existingWorktree: existingWt,
    remoteCheckout,
    prsUnsupported,
    pull,
    push,
    pushBranch,
    publishBranch,
    openWorktree,
    checkoutBranch,
    checkoutRemoteBranch,
    checkoutDetached,
    openCreatePr,
  } = ctx;

  const promptPublishBranch = () => {
    const upstreamResolves = publishUsesConfiguredUpstream(info, branches);
    const { target: defaultValue, remote: defaultRemote } = resolveDefaultPublishTarget(
      branches,
      b,
      upstream,
      upstreamResolves,
      info?.upstreamRemote,
    );
    requestPrompt({
      title: i18n.t("navigation:menus.branch.publishTitle", { branch: b }),
      message: i18n.t("navigation:menus.branch.publishMessage", { branch: b }),
      placeholder: i18n.t("navigation:menus.branch.publishPlaceholder"),
      defaultValue,
      confirmLabel: i18n.t("navigation:menus.branch.publishConfirm"),
      onSubmit: (up) =>
        void run(() => publishBranch(b, up, up === defaultValue ? defaultRemote : undefined)),
    });
  };
  const pushLocalBranch = () => {
    if (needsPublishPrompt) {
      promptPublishBranch();
      return;
    }
    act(() => pushBranch(b));
  };

  const top: MenuItem[] = [];
  if (isLocal && isCurrent) {
    top.push({
      label: i18n.t("navigation:menus.branch.pullFastForward"),
      icon: <PullIcon className="h-4 w-4" />,
      shortcut: ShortcutId.Pull,
      onClick: () => { close(); void pull(); },
    });
    top.push({
      label: i18n.t("navigation:menus.branch.push"),
      icon: <PushIcon className="h-4 w-4" />,
      shortcut: ShortcutId.Push,
      onClick: needsPublishPrompt ? promptPublishBranch : () => { close(); void push(); },
    });
  } else if (isLocal) {
    top.push({
      label: i18n.t("navigation:menus.branch.pushBranch", { branch: b }),
      icon: <PushIcon className="h-4 w-4" />,
      onClick: pushLocalBranch,
    });
  }
  // Open worktree stays a promoted one-click; the rest of worktree management is
  // grouped in the Worktree fan below.
  if (existingWt) {
    top.push({
      label: i18n.t("navigation:menus.branch.openWorktree"),
      icon: <FolderIcon className="h-4 w-4 text-[color:var(--accent)]" />,
      onClick: () => { close(); void openWorktree(existingWt.path); },
    });
  }
  if (!isCurrent && !existingWt) {
    const checkoutRemoteDetached = () =>
      act(() => checkoutDetached(`refs/remotes/${b}`, { ref: b, kind: "remote", label: b }));
    top.push({
      label: remoteCheckout
        ? i18n.t("navigation:menus.branch.checkoutBranch", { branch: remoteCheckout.branch })
        : isRemote
          ? i18n.t("navigation:menus.branch.checkoutDetachedParen", { branch: b })
          : i18n.t("navigation:menus.branch.checkoutBranch", { branch: b }),
      icon: <CheckIcon className="h-4 w-4" />,
      onClick: remoteCheckout
        ? () => act(() => checkoutRemoteBranch(remoteCheckout.remote, remoteCheckout.branch))
        : isRemote
          ? checkoutRemoteDetached
          : () => act(() => checkoutBranch(b)),
    });
    if (isRemote && remoteCheckout) {
      top.push({
        label: i18n.t("navigation:menus.branch.checkoutDetached", { branch: b }),
        icon: <HashIcon className="h-4 w-4" />,
        onClick: checkoutRemoteDetached,
      });
    }
  }
  // Last of the everyday verbs: a pull request opens *from* this branch, so it
  // is offered on any local branch rather than only the checked-out one —
  // `gh pr create --head` does not require a checkout either. It sits below
  // Checkout because checking out is the commoner thing to want on a branch
  // you are pointing at. An unpublished branch still qualifies: that is the
  // state you are in most often when you want a pull request, and the form
  // publishes before it creates. Hidden only on a forge with no pull requests;
  // an unknown forge (still detecting) counts as capable, matching the PR
  // list's own gate.
  if (isLocal && !prsUnsupported) {
    top.push({
      label: i18n.t("navigation:menus.branch.openPullRequest"),
      icon: <PullRequestIcon className="h-4 w-4" />,
      onClick: () => openCreatePr(b),
    });
  }
  return top;
}
