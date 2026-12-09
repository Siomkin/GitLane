import { useTranslation } from "react-i18next";
import { FileTextIcon, FolderIcon } from "@/components/ui/icons";
import { remoteUnavailableLabel, useIsRemoteRepo } from "@/hooks/useIsRemoteRepo";
import { useRepo } from "@/store/repo";
import { useUi, FileMenuKind, type FileMenu } from "@/store/ui";
import { MenuPanel, type MenuItem } from "@/components/chrome/overlays/shared";
import { useCopyCluster } from "./copyCluster";
import { useExternalEditorItems } from "./externalEditorItems";
import { getRevealLabel } from "./revealLabel";

// Repository Files browser row (`kind: "repoFile"`): in-app open, external
// editors, reveal in file manager, and copy actions.
export function RepoFileMenu({
  menu,
}: {
  menu: Extract<FileMenu, { kind: typeof FileMenuKind.RepoFile }>;
}) {
  const { t } = useTranslation("navigation");
  const close = useUi((s) => s.closeOverlays);
  const requestOpenRepoFile = useRepo((s) => s.requestOpenRepoFile);
  const revealInFileManager = useRepo((s) => s.revealInFileManager);
  const localOnly = useIsRemoteRepo() ? remoteUnavailableLabel() : undefined;
  const { path } = menu;
  const copyCluster = useCopyCluster(path);
  const editorItems = useExternalEditorItems(path);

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

  return (
    <MenuPanel
      left={menu.x}
      top={menu.y}
      groups={[openGroup, copyCluster("file")]}
      onClose={close}
      width={240}
    />
  );
}
