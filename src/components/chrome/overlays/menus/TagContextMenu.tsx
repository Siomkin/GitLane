import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon, CopyIcon, PlusIcon, PushIcon, WarningIcon } from "@/components/ui/icons";
import { localized } from "@/lib/i18n";
import { defaultRemoteName } from "@/lib/remotes/remoteAccounts";
import {
  classifyTagRemoteStatus,
  RemoteTagsProbeStatus,
  TagRemoteStatus,
} from "@/lib/tagRemoteStatus";
import { useRepo } from "@/store/repo";
import { useUi, tagMenuOf } from "@/store/ui";
import { MenuPanel, useBranchOp, type MenuItem } from "@/components/chrome/overlays/shared";
import { promptCreateWorktree } from "./prompts";
import { TagContextStatusHeader } from "./TagContextStatusHeader";

/** Right-click menu on a tag ref (graph pill or navigator row). Tags are
 * immutable pointers, so the menu reads the tagged commit and offers the same
 * "go to / branch from this point" actions as a commit, plus copy, push, and
 * delete. Delete comes in two strengths — local-only (fetch re-imports the tag
 * while it exists on the remote) and local + remote — collapsed under a
 * Danger zone submenu, matching the branch menu's treatment of its destructive
 * verbs. Push and delete name the actual remote (GL-129); with several remotes
 * configured, push becomes a per-remote submenu while delete-everywhere targets
 * the default remote. */
export function TagContextMenu() {
  const { t } = useTranslation("navigation");
  const menu = useUi(tagMenuOf);
  const close = useUi((s) => s.closeOverlays);
  const requestConfirm = useUi((s) => s.requestConfirm);
  const requestPrompt = useUi((s) => s.requestPrompt);
  const openCreateBranchFrom = useUi((s) => s.openCreateBranchFrom);
  const workdir = useRepo((s) => s.summary?.workdir ?? s.summary?.path ?? "");
  const checkoutDetached = useRepo((s) => s.checkoutDetached);
  const createWorktreeAt = useRepo((s) => s.createWorktreeAt);
  const remotes = useRepo((s) => s.remotes);
  const remoteTags = useRepo((s) => s.remoteTags);
  const refreshRemoteTags = useRepo((s) => s.refreshRemoteTags);
  const pushTag = useRepo((s) => s.pushTag);
  const deleteTag = useRepo((s) => s.deleteTag);
  const run = useBranchOp();

  useEffect(() => {
    if (!menu || remotes.length === 0 || remoteTags.status !== RemoteTagsProbeStatus.Idle) return;
    void refreshRemoteTags();
  }, [menu, remotes.length, remoteTags.status, refreshRemoteTags]);

  if (!menu) return null;

  const { name, sha, refOid } = menu;
  // Resolved once and passed to the write, so the confirm and the push/delete
  // always name the same remote.
  const defaultRemote = defaultRemoteName(remotes);
  const tagStatus = classifyTagRemoteStatus(name, refOid, sha, remoteTags);
  const pushEmphasis = tagStatus === TagRemoteStatus.LocalOnly ? ("accent" as const) : undefined;

  // Operate on the peeled commit `sha`, never the tag name: a branch and tag can
  // share a short name, and `git branch new <name>` then fails as ambiguous.
  // `name` stays only for labels and the default worktree path.
  // Groups: checkout + push · create · copy · danger zone.
  const groups: MenuItem[][] = [
    [{ label: t("menus.tag.checkoutDetached"), icon: <CheckIcon className="h-4 w-4" />, onClick: () => { close(); void run(() => checkoutDetached(sha)); } },
    remotes.length > 1
      ? {
          label: t("menus.tag.pushTagTo"),
          icon: <PushIcon className="h-4 w-4" />,
          emphasis: pushEmphasis,
          submenu: remotes.map((r) => ({
            label: r.name,
            onClick: () => {
              close();
              void run(() => pushTag(name, r.name));
            },
          })),
        }
      : {
          label: t("menus.tag.pushTagToRemote", { remote: defaultRemote }),
          icon: <PushIcon className="h-4 w-4" />,
          emphasis: pushEmphasis,
          onClick: () => {
            close();
            void run(() => pushTag(name, defaultRemote));
          },
        }],
    [{
      label: t("menus.common.create"),
      icon: <PlusIcon className="h-4 w-4" />,
      submenu: [
        { label: t("menus.tag.branchFromHere"), onClick: () => openCreateBranchFrom(sha) },
        { label: t("menus.tag.worktreeFromTag"), onClick: () => promptCreateWorktree(requestPrompt, run, createWorktreeAt, sha, workdir, name, { detached: true }) },
      ],
    }],
    [{
      label: t("menus.tag.copyTagName"),
      icon: <CopyIcon className="h-4 w-4" />,
      onClick: () => { close(); void navigator.clipboard?.writeText(name); },
    }],
    [{
      label: t("menus.common.dangerZone"),
      icon: <WarningIcon className="h-4 w-4" />,
      tone: "danger",
      submenu: [
        {
          label: t("menus.tag.deleteLocal"),
          danger: true,
          onClick: () =>
            requestConfirm({
              title: localized("navigation:menus.tag.deleteLocalTitle", { name }),
              message: localized("navigation:menus.tag.deleteLocalMessage", { remote: defaultRemote }),
              confirmLabel: localized("navigation:menus.tag.deleteLocal"),
              danger: true,
              onConfirm: () => void run(() => deleteTag(name, refOid)),
            }),
        },
        {
          label: t("menus.tag.deleteEverywhere", { remote: defaultRemote }),
          danger: true,
          onClick: () =>
            requestConfirm({
              title: localized("navigation:menus.tag.deleteEverywhereTitle", { name }),
              message: localized("navigation:menus.tag.deleteEverywhereMessage", { remote: defaultRemote }),
              confirmLabel: localized("navigation:menus.tag.deleteEverywhere", { remote: defaultRemote }),
              danger: true,
              onConfirm: () => void run(() => deleteTag(name, refOid, true, defaultRemote)),
            }),
        },
      ],
    }],
  ];

  return (
    <MenuPanel
      left={menu.x}
      top={menu.y}
      groups={groups}
      onClose={close}
      width={256}
      heading={
        remotes.length > 0 ? (
          <TagContextStatusHeader
            name={name}
            sha={sha}
            refOid={refOid}
            defaultRemote={defaultRemote}
          />
        ) : undefined
      }
    />
  );
}
