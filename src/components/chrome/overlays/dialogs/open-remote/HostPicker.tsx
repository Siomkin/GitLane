import { useTranslation } from "react-i18next";
import type { SshConnection } from "@/lib/api";
import { cn } from "@/lib/cn";
import { REMOTE_LOCATOR_PREFIX } from "@/lib/paths";
import { focusRing } from "@/lib/ui";
import { connectionOrigin, useRemoteSessions } from "@/store/remoteSessions";
import { PlusIcon, ServerIcon, SettingsIcon } from "@/components/ui/icons";
import { connectionBadges } from "./model";
import { ConnectedBadge, EnvInitBadges } from "./SshConnectionBadges";

const rowClass = cn(
  "flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13px] text-neutral-700 hover:bg-black/5 disabled:opacity-50 dark:text-neutral-200 dark:hover:bg-white/5",
  focusRing,
);

/** Step one: which machine. Saved connections first, then `~/.ssh/config`
 * hosts (usable without saving), then adding a connection. */
export function HostPicker({
  connections,
  sshHosts,
  busy,
  onPick,
  onAdd,
}: {
  connections: SshConnection[];
  sshHosts: string[];
  busy: boolean;
  /** Connect to this origin (a saved connection's key is applied by the backend). */
  onPick: (origin: string) => void;
  onAdd: () => void;
}) {
  const { t } = useTranslation("graph");
  const byOrigin = useRemoteSessions((s) => s.byOrigin);
  const savedHosts = new Set(connections.filter((c) => !c.user && !c.port).map((c) => c.host));
  const configHosts = sshHosts.filter((h) => !savedHosts.has(h));
  return (
    <div className="mt-4 max-h-80 overflow-y-auto rounded-xl border border-black/10 dark:border-white/10">
      <ul
        aria-label={t("dialogs.openRemote.hostsAriaLabel")}
        className="divide-y divide-black/[0.06] dark:divide-white/[0.06]"
      >
        {connections.map((c) => {
          const origin = connectionOrigin(c);
          const badges = connectionBadges(c);
          const connected = byOrigin[origin]?.state === "connected";
          return (
            <li key={origin}>
              <button type="button" disabled={busy} onClick={() => onPick(origin)} className={rowClass}>
                <ServerIcon className="h-4 w-4 shrink-0 text-[color:var(--accent)]" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-semibold text-neutral-800 dark:text-neutral-100">{c.name}</span>
                    {connected && <ConnectedBadge />}
                  </span>
                  <span className="mt-0.5 block truncate font-mono text-[11.5px] text-neutral-500 dark:text-neutral-400">
                    {origin.slice(REMOTE_LOCATOR_PREFIX.length)}
                    {c.identityFile ? ` · ${c.identityFile}` : ""}
                  </span>
                  <EnvInitBadges badges={badges} />
                </span>
              </button>
            </li>
          );
        })}
        {configHosts.map((h) => (
          <li key={h}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onPick(`${REMOTE_LOCATOR_PREFIX}${h}`)}
              title={t("dialogs.openRemote.fromSshConfigTitle")}
              className={rowClass}
            >
              <SettingsIcon className="h-4 w-4 shrink-0 text-neutral-400" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{h}</span>
                <span className="mt-0.5 block text-[11.5px] text-neutral-400">
                  {t("dialogs.openRemote.fromSshConfigSubtitle")}
                </span>
              </span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" disabled={busy} onClick={onAdd} className={cn(rowClass, "py-2.5")}>
            <PlusIcon className="h-4 w-4 shrink-0 text-neutral-400" />
            {t("dialogs.openRemote.addConnectionRow")}
          </button>
        </li>
      </ul>
    </div>
  );
}
