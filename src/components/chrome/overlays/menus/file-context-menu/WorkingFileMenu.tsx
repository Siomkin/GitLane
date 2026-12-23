import { useTranslation } from "react-i18next";
import { localized } from "@/lib/i18n";
import { fileWriteGuard, operationFileGuard } from "@/lib/advancedRepoState";
import { remoteUnavailableLabel, useIsRemoteRepo } from "@/hooks/useIsRemoteRepo";
import type { DiscardFilePreview } from "@/lib/api";
import { basename } from "@/lib/paths";
import {
  ClockIcon,
  EditIcon,
  ExternalLinkIcon,
  FileTextIcon,
  StashIcon,
  TrashIcon,
} from "@/components/ui/icons";
import { openFileHistoryGuarded as openFileHistory } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { useUi, FileMenuKind, type FileMenu } from "@/store/ui";
import { MenuPanel, type MenuItem } from "@/components/chrome/overlays/shared";
import { uncommittedFileMenuActions } from "@/features/changes/file-menu/uncommittedFileMenu";
import { previewConfirm } from "@/components/chrome/overlays/menus/previewConfirm";
import { useCopyCluster } from "./copyCluster";
import { useExternalEditorItems } from "./externalEditorItems";
import { useIgnoreSubmenu } from "./ignoreSubmenu";
import { getRevealLabel } from "./revealLabel";
import { lookupWorkingEntry } from "./workingEntry";

// Working-tree rows (`kind: "working"`): ADR 0002 layout + GL-337 deferred verbs.
export function WorkingFileMenu({
  menu,
}: {
  menu: Extract<FileMenu, { kind: typeof FileMenuKind.Working }>;
}) {
  const { t } = useTranslation("navigation");
  const close = useUi((s) => s.closeOverlays);
  const requestConfirm = useUi((s) => s.requestConfirm);
  const discardFile = useRepo((s) => s.discardFile);
  const requestOpenRepoFile = useRepo((s) => s.requestOpenRepoFile);
  const previewDiscardFile = useRepo((s) => s.previewDiscardFile);
  const revealInFileManager = useRepo((s) => s.revealInFileManager);
  const openPathDefault = useRepo((s) => s.openPathDefault);
  // The file manager and apps are on this computer, not the server.
  const localOnly = useIsRemoteRepo() ? remoteUnavailableLabel() : undefined;
  const stopTracking = useRepo((s) => s.stopTracking);
  const createWorkingTreePatch = useRepo((s) => s.createWorkingTreePatch);
  const stashFile = useRepo((s) => s.stashFile);
  const repoPath = useRepo((s) => s.summary?.path ?? null);
  const changes = useRepo((s) => s.changes);
  const operation = useRepo((s) => s.operation);
  const { path, discard } = menu;
  const fileName = basename(path);
  const copyCluster = useCopyCluster(path);
  const editorItems = useExternalEditorItems(path);
  const ignoreSubmenu = useIgnoreSubmenu(path);

  const entry = lookupWorkingEntry(changes.unstaged, changes.staged, path, discard.staged);
  const untracked = entry?.status === "U";
  const renamed = entry?.status === "R";
  const fileGuard =
    (discard.staged ? operationFileGuard(operation, [path]) : null) ?? fileWriteGuard(entry, changes);
  const deferred = uncommittedFileMenuActions(entry);

  const { staged } = discard;
  const showDiscard = !untracked && !renamed;
  const showHistory = !untracked;

  // Groups: discard · stash · ignore+tracking/patch · open+edit+delete ·
  // history · copy. Each is built independently; the panel skips empty ones.
  // Ignore shares a group with Stop tracking / Create patch — they read as one
  // "what git does with this path" block and had no divider between them.
  const discardGroup: MenuItem[] = [];
  const stashGroup: MenuItem[] = [];
  const trackingGroup: MenuItem[] = [];
  const openGroup: MenuItem[] = [];
  const historyGroup: MenuItem[] = [];

  if (showDiscard) {
    discardGroup.push({
      label: staged ? t("menus.file.unstageAndDiscard") : t("menus.file.discardChanges"),
      icon: <TrashIcon className="h-4 w-4" />,
      danger: true,
      disabled: !!fileGuard,
      disabledReason: fileGuard ?? undefined,
      onClick: () =>
        void previewConfirm<DiscardFilePreview>({
          requestConfirm,
          title: localized("navigation:menus.file.discardTitle", { fileName }),
          message: localized("navigation:menus.file.discardMessage"),
          confirmLabel: localized(
            staged ? "navigation:menus.file.unstageAndDiscardConfirm" : "navigation:menus.file.discardChanges",
          ),
          danger: true,
          preview: () =>
            repoPath
              ? previewDiscardFile(repoPath, path, null, staged)
              : Promise.reject(new Error(t("menus.common.noRepository"))),
          onConfirm: (preview) => {
            if (repoPath) {
              void discardFile(repoPath, path, null, staged, preview.expectedState);
            }
          },
        }),
    });
  }

  if (deferred.stashFile) {
    stashGroup.push({
      label: t("menus.file.stashThisFile"),
      icon: <StashIcon className="h-4 w-4" />,
      disabled: !!fileGuard,
      disabledReason: fileGuard ?? undefined,
      onClick: () => {
        close();
        requestConfirm({
          title: localized("navigation:menus.file.stashFileTitle", { fileName }),
          message: localized("navigation:menus.file.stashFileMessage"),
          confirmLabel: localized("navigation:menus.file.stashFileConfirm"),
          onConfirm: () => {
            void stashFile(path);
          },
        });
      },
    });
  }

  // Ignore… is offered on every working-tree row, staged or not (ADR 0002 revised).
  trackingGroup.push({
    label: t("menus.file.ignore"),
    icon: <FileTextIcon className="h-4 w-4" />,
    submenu: ignoreSubmenu(),
  });

  if (deferred.stopTracking) {
    trackingGroup.push({
      label: t("menus.file.stopTracking"),
      icon: <TrashIcon className="h-4 w-4" />,
      // Hover-only rose — not always-red like Discard (GL-337).
      tone: "danger",
      disabled: !!fileGuard,
      disabledReason: fileGuard ?? undefined,
      onClick: () => {
        close();
        requestConfirm({
          title: localized("navigation:menus.file.stopTrackingTitle", { fileName }),
          message: localized("navigation:menus.file.stopTrackingMessage"),
          confirmLabel: localized("navigation:menus.file.stopTracking"),
          danger: true,
          onConfirm: () => {
            void stopTracking(path);
          },
        });
      },
    });
  }

  if (deferred.createPatch) {
    trackingGroup.push({
      label: t("menus.file.createPatch"),
      icon: <FileTextIcon className="h-4 w-4" />,
      onClick: () => {
        close();
        void createWorkingTreePatch(path);
      },
    });
  }

  // Open / Edit / Delete share one section — open-in-app, OS open, and
  // remove-from-disk are the local file verbs (GL-337). Diff Tool stays
  // out until prefs exist to configure it.
  if (deferred.openDefaultApp) {
    openGroup.push(...editorItems);
  }
  const openSubmenu: MenuItem[] = [];
  if (deferred.openDefaultApp) {
    openSubmenu.push({
      label: t("menus.file.defaultApplication"),
      disabled: !!localOnly,
      disabledReason: localOnly,
      onClick: () => {
        close();
        void openPathDefault(path);
      },
    });
  }
  openSubmenu.push({
    label: getRevealLabel(),
    disabled: !!localOnly,
    disabledReason: localOnly,
    onClick: () => {
      close();
      void revealInFileManager(path);
    },
  });
  openGroup.push({
    label: t("menus.file.open"),
    icon: <ExternalLinkIcon className="h-4 w-4" />,
    submenu: openSubmenu,
  });
  if (deferred.edit) {
    openGroup.push({
      label: t("menus.file.edit"),
      icon: <EditIcon className="h-4 w-4" />,
      onClick: () => {
        close();
        requestOpenRepoFile(path);
      },
    });
  }
  if (deferred.deleteFile) {
    openGroup.push({
      label: t("menus.file.deleteFile"),
      icon: <TrashIcon className="h-4 w-4" />,
      danger: true,
      disabled: !!fileGuard,
      disabledReason: fileGuard ?? undefined,
      onClick: () =>
        void previewConfirm<DiscardFilePreview>({
          requestConfirm,
          title: localized("navigation:menus.file.deleteFileTitle", { fileName }),
          message: localized("navigation:menus.file.deleteFileMessage"),
          confirmLabel: localized("navigation:menus.file.deleteFile"),
          danger: true,
          preview: () =>
            repoPath
              ? previewDiscardFile(repoPath, path, null, staged)
              : Promise.reject(new Error(t("menus.common.noRepository"))),
          onConfirm: (preview) => {
            if (repoPath) {
              void discardFile(repoPath, path, null, staged, preview.expectedState);
            }
          },
        }),
    });
  }

  if (showHistory) {
    historyGroup.push({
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
    });
  }

  return (
    <MenuPanel
      left={menu.x}
      top={menu.y}
      groups={[
        discardGroup,
        stashGroup,
        trackingGroup,
        openGroup,
        historyGroup,
        copyCluster("file"),
      ]}
      onClose={close}
      width={240}
    />
  );
}
