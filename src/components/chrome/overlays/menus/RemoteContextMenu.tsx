import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { effectiveRemoteInfo } from "@/lib/remotes/remoteForge";
import { CloudIcon } from "@/components/ui/icons";
import { useRepo } from "@/store/repo";
import { remoteMenuOf, useUi } from "@/store/ui";
import { MenuPanel } from "@/components/chrome/overlays/shared";
import { remoteMenuGroups } from "./remoteMenuActions";

/** Right-click menu on a remote's root folder in the navigator tree. */
export function RemoteContextMenu() {
  // Subscribes to the language; the shared rows read it through `i18n`.
  const { t } = useTranslation("settings");
  const menu = useUi(remoteMenuOf);
  const close = useUi((s) => s.closeOverlays);
  const remote = useRepo((s) => s.remotes.find((r) => r.name === menu?.remote));

  // The remote can be removed outside GitLane while its menu is open. An open
  // slot with nothing rendered would keep the keyboard.
  const orphaned = menu !== null && !remote;
  useEffect(() => {
    if (orphaned) close();
  }, [orphaned, close]);

  if (!menu || !remote) return null;

  const host = effectiveRemoteInfo(remote).displayHost;
  const heading = (
    <div className="flex w-full items-center gap-1.5">
      <CloudIcon className="h-3.5 w-3.5 shrink-0 text-[color:var(--accent)]" />
      <span className="min-w-0 truncate font-mono text-[12px] font-medium text-neutral-800 dark:text-neutral-100">
        {remote.name}
      </span>
      {remote.isDefault && (
        <span className="shrink-0 text-[10px] font-medium text-[color:var(--accent)]">
          {t("repoSettings.remotes.defaultBadge")}
        </span>
      )}
      {host && <span className="ml-auto min-w-0 truncate font-mono text-[10.5px] text-neutral-400">{host}</span>}
    </div>
  );

  return (
    <MenuPanel
      left={menu.x}
      top={menu.y}
      groups={remoteMenuGroups(remote, { includeRemove: true })}
      onClose={close}
      width={248}
      heading={heading}
    />
  );
}
