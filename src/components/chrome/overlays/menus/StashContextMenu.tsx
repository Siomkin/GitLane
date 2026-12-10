import { useTranslation } from "react-i18next";
import { CheckIcon, CopyIcon, EditIcon, FileTextIcon, TrashIcon } from "@/components/ui/icons";
import { localized } from "@/lib/i18n";
import { useRepo } from "@/store/repo";
import { useUi, stashMenuOf } from "@/store/ui";
import { MenuPanel, useBranchOp, type MenuItem } from "@/components/chrome/overlays/shared";

export function StashContextMenu() {
  const { t } = useTranslation("navigation");
  const menu = useUi(stashMenuOf);
  const close = useUi((s) => s.closeOverlays);
  const requestConfirm = useUi((s) => s.requestConfirm);
  const requestPrompt = useUi((s) => s.requestPrompt);
  const openStackedReview = useUi((s) => s.openStackedReview);
  const startStashRename = useUi((s) => s.startStashRename);
  const applyStash = useRepo((s) => s.applyStash);
  const branchFromStash = useRepo((s) => s.branchFromStash);
  const dropStash = useRepo((s) => s.dropStash);
  const run = useBranchOp();
  if (!menu) return null;

  // Everything acts on the stash's commit oid — a `stash@{n}` index captured
  // when the menu opened can drift if another worktree/terminal touches the
  // stash stack before the click lands (GL-117).
  const { oid, message } = menu;

  // Groups: inspect · apply · copy · destroy. The panel draws the dividers.
  const groups: MenuItem[][] = [
    [
      {
        label: t("menus.stash.viewChanges"),
        icon: <FileTextIcon className="h-4 w-4" />,
        onClick: () => { close(); openStackedReview(oid, t("menus.stash.reviewTitle", { message })); },
      },
      {
        label: t("menus.stash.rename"),
        icon: <EditIcon className="h-4 w-4" />,
        onClick: () => { close(); startStashRename(oid, menu.surface ?? "graph"); },
      },
    ],
    [{
      label: t("menus.stash.apply"),
      icon: <CheckIcon className="h-4 w-4" />,
      submenu: [
        { label: t("menus.stash.apply"), onClick: () => { close(); void run(() => applyStash(oid, false)); } },
        { label: t("menus.stash.applyWithIndex"), onClick: () => { close(); void run(() => applyStash(oid, false, true)); } },
        { label: t("menus.stash.pop"), onClick: () => { close(); void run(() => applyStash(oid, true)); } },
        {
          label: t("menus.stash.applyToNewBranch"),
          onClick: () =>
            requestPrompt({
              title: t("menus.stash.applyToNewBranchTitle"),
              message: t("menus.stash.applyToNewBranchMessage"),
              placeholder: t("menus.stash.applyToNewBranchPlaceholder"),
              confirmLabel: t("menus.stash.applyToNewBranchConfirm"),
              onSubmit: (branch) => void run(() => branchFromStash(oid, branch)),
            }),
        },
      ],
    }],
    [{
      label: t("menus.common.copy"),
      icon: <CopyIcon className="h-4 w-4" />,
      submenu: [
        { label: t("menus.stash.copySha"), onClick: () => { close(); void navigator.clipboard?.writeText(oid); } },
        { label: t("menus.stash.copyMessage"), onClick: () => { close(); void navigator.clipboard?.writeText(message); } },
      ],
    }],
    [{
      label: t("menus.stash.drop"),
      icon: <TrashIcon className="h-4 w-4" />,
      danger: true,
      onClick: () =>
        requestConfirm({
          title: localized("navigation:menus.stash.dropTitle"),
          message: localized("navigation:menus.stash.dropMessage"),
          icon: "stash",
          facts: [{ label: localized("navigation:menus.stash.dropFactLabel"), value: message }],
          confirmLabel: localized("navigation:menus.stash.dropConfirm"),
          danger: true,
          onConfirm: () => void run(() => dropStash(oid)),
        }),
    }],
  ];

  return <MenuPanel left={menu.x} top={menu.y} groups={groups} onClose={close} width={240} />;
}
