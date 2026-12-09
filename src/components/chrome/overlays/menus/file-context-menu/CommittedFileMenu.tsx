import { useTranslation } from "react-i18next";
import { ClockIcon, FileTextIcon, FolderIcon, RefreshIcon } from "@/components/ui/icons";
import { localized } from "@/lib/i18n";
import { remoteUnavailableLabel, useIsRemoteRepo } from "@/hooks/useIsRemoteRepo";
import { openFileHistoryGuarded as openFileHistory } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { useUi, FileMenuKind, type FileMenu } from "@/store/ui";
import { MenuPanel, type MenuItem } from "@/components/chrome/overlays/shared";
import { useCopyCluster } from "./copyCluster";
import { useExternalEditorItems } from "./externalEditorItems";
import { getRevealLabel } from "./revealLabel";

// Committed file menu (ADR 0003): Restore… then open / reveal / history / copy.
export function CommittedFileMenu({
  menu,
}: {
  menu: Extract<FileMenu, { kind: typeof FileMenuKind.Committed }>;
}) {
  const { t } = useTranslation("navigation");
  const close = useUi((s) => s.closeOverlays);
  const requestConfirm = useUi((s) => s.requestConfirm);
  const showToast = useUi((s) => s.showToast);
  const requestOpenRepoFile = useRepo((s) => s.requestOpenRepoFile);
  const revealInFileManager = useRepo((s) => s.revealInFileManager);
  const localOnly = useIsRemoteRepo() ? remoteUnavailableLabel() : undefined;
  const worktreeDiffersFromCommit = useRepo((s) => s.worktreeDiffersFromCommit);
  const restorePathFromCommit = useRepo((s) => s.restorePathFromCommit);
  const { path, restore } = menu;
  const copyCluster = useCopyCluster(path);
  const editorItems = useExternalEditorItems(path);

  const restoreGroup: MenuItem[] = [];
  if (restore) {
    const { commitOid } = restore;
    const shortOid = commitOid.slice(0, 7);
    restoreGroup.push({
      label: t("menus.file.restoreFromCommit"),
      icon: <RefreshIcon className="h-4 w-4" />,
      danger: true,
      onClick: () => {
        close();
        void (async () => {
          try {
            const wouldChange = await worktreeDiffersFromCommit(commitOid, path);
            if (!wouldChange) {
              // The worktree already matches the commit blob, so restoring would
              // rewrite identical bytes — skip the write and say so. This one
              // stays loud: the early return happens *before* the confirm
              // dialog, so silence would make the menu item look broken.
              showToast(t("menus.file.alreadyMatchesToast", { path, shortOid }));
              return;
            }
            requestConfirm({
              title: localized("navigation:menus.file.restoreTitle", { path }),
              message: localized("navigation:menus.file.restoreMessage", { shortOid }),
              confirmLabel: localized("navigation:menus.file.restoreConfirm"),
              danger: true,
              onConfirm: () => {
                void restorePathFromCommit(commitOid, path);
              },
            });
          } catch (error) {
            showToast(error, "error");
          }
        })();
      },
    });
  }
  const openGroup: MenuItem[] = [
    {
      label: t("menus.file.openFile"),
      icon: <FileTextIcon className="h-4 w-4" />,
      onClick: () => {
        close();
        requestOpenRepoFile(path);
      },
    },
    ...editorItems,
    {
      label: getRevealLabel(),
      icon: <FolderIcon className="h-4 w-4" />,
      disabled: !!localOnly,
      disabledReason: localOnly,
      onClick: () => {
        close();
        void revealInFileManager(path);
      },
    },
  ];
  const historyGroup: MenuItem[] = [
    {
      label: t("menus.common.history"),
      icon: <ClockIcon className="h-4 w-4" />,
      submenu: [
        {
          label: t("menus.common.fileHistory"),
          onClick: () => {
            close();
            void openFileHistory(path);
          },
        },
        {
          label: t("menus.common.blame"),
          onClick: () => {
            close();
            void openFileHistory(path, "blame");
          },
        },
      ],
    },
  ];

  return (
    <MenuPanel
      left={menu.x}
      top={menu.y}
      groups={[restoreGroup, openGroup, historyGroup, copyCluster("file")]}
      onClose={close}
      width={240}
    />
  );
}
