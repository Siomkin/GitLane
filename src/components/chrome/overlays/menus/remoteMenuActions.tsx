import type { RemoteInfo } from "@/lib/api";
import { i18n } from "@/lib/i18n";
import { isRedactedRemoteUrl } from "@/lib/remotes/remoteUrlRedaction";
import { CopyIcon, EditIcon, PlusIcon, SettingsIcon, TrashIcon } from "@/components/ui/icons";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import type { MenuItem } from "@/components/chrome/overlays/shared";
import { removeRemoteConfirm } from "./removeRemoteConfirm";

const ICON = "h-4 w-4";

/** Copy rows for a remote. A redacted URL is display text, not a usable URL, so
 * it is never offered. */
function copyItems({ fetchUrl, pushUrl }: RemoteInfo): MenuItem[] {
  const copy = (label: string, url: string): MenuItem[] =>
    !url || isRedactedRemoteUrl(url)
      ? []
      : [
          {
            label,
            icon: <CopyIcon className={ICON} />,
            onClick: () => {
              useUi.getState().closeOverlays();
              void navigator.clipboard?.writeText(url);
            },
          },
        ];
  if (!pushUrl || fetchUrl === pushUrl) return copy(i18n.t("navigation:menus.remote.copyUrl"), fetchUrl);
  return [
    ...copy(i18n.t("navigation:menus.remote.copyFetchUrl"), fetchUrl),
    ...copy(i18n.t("navigation:menus.remote.copyPushUrl"), pushUrl),
  ];
}

/** Remote-level rows shared by the remote menu and the branch menu, in groups.
 * `includeRemove` stays off in the branch menu, where removing a whole remote
 * would sit too close to branch actions. */
export function remoteMenuGroups(remote: RemoteInfo, { includeRemove }: { includeRemove: boolean }): MenuItem[][] {
  const { name } = remote;
  const openRemotes = useUi.getState().openRepoSettings;
  const remove = async () => {
    try {
      await useRepo.getState().removeRemote(name);
    } catch (e) {
      useUi
        .getState()
        .showToast(`${i18n.t("settings:repoSettings.remotes.removeFailure", { name })}: ${String(e)}`, "error");
    }
  };
  return [
    [
      {
        label: i18n.t("navigation:menus.remote.editUrl"),
        icon: <EditIcon className={ICON} />,
        onClick: () => openRemotes("remotes", { kind: "edit", remote: name }),
      },
      {
        label: i18n.t("navigation:navigator.addRemote"),
        icon: <PlusIcon className={ICON} />,
        onClick: () => openRemotes("remotes", { kind: "add" }),
      },
    ],
    copyItems(remote),
    [
      {
        label: i18n.t("navigation:menus.remote.manage"),
        icon: <SettingsIcon className={ICON} />,
        onClick: () => openRemotes("remotes"),
      },
    ],
    includeRemove
      ? [
          {
            label: i18n.t("navigation:menus.remote.remove"),
            icon: <TrashIcon className={ICON} />,
            danger: true,
            onClick: () => useUi.getState().requestConfirm(removeRemoteConfirm(name, () => void remove())),
          },
        ]
      : [],
  ];
}
