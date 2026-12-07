import { useTranslation } from "react-i18next";
import { FileTextIcon, FolderIcon } from "@/components/ui/icons";
import { remoteUnavailableLabel, useIsRemoteRepo } from "@/hooks/useIsRemoteRepo";
import { useRepo } from "@/store/repo";
import { useUi, FileMenuKind, type FileMenu } from "@/store/ui";
import { MenuPanel, type MenuItem } from "@/components/chrome/overlays/shared";
import { useCopyCluster } from "./copyCluster";
import { useIgnoreSubmenu } from "./ignoreSubmenu";
import { getRevealLabel } from "./revealLabel";

// Directory header (Tree view): Ignore folder on working-tree dirs; otherwise
// Reveal + Copy (ADR 0003 committed dirs — no recursive Restore).
export function DirectoryFileMenu({
  menu,
}: {
  menu: Extract<FileMenu, { kind: typeof FileMenuKind.Directory }>;
}) {
  const { t } = useTranslation("navigation");
  const close = useUi((s) => s.closeOverlays);
  const revealInFileManager = useRepo((s) => s.revealInFileManager);
  const localOnly = useIsRemoteRepo() ? remoteUnavailableLabel() : undefined;
  const { path, working } = menu;
  const copyCluster = useCopyCluster(path);
  const ignoreSubmenu = useIgnoreSubmenu(path);

  const ignore: MenuItem[] = [];
  if (working) {
    ignore.push({
      label: t("menus.file.ignoreFolder"),
      icon: <FileTextIcon className="h-4 w-4" />,
      submenu: ignoreSubmenu({ dir: true }),
    });
  }
  const reveal: MenuItem[] = [{
    label: getRevealLabel(),
    icon: <FolderIcon className="h-4 w-4" />,
    disabled: !!localOnly,
    disabledReason: localOnly,
    onClick: () => {
      close();
      void revealInFileManager(path);
    },
  }];
  return (
    <MenuPanel
      left={menu.x}
      top={menu.y}
      groups={[ignore, reveal, copyCluster("folder")]}
      onClose={close}
      width={240}
    />
  );
}
