// Settings → SSH Connections (remote-ssh-repos D11): the saved connections the
// open-remote dialog offers, with add, edit and remove. The form is the same
// one the dialog uses.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SshConnection } from "@/lib/api";
import { cn } from "@/lib/cn";
import { isRemoteLocator, REMOTE_LOCATOR_PREFIX, remoteOrigin } from "@/lib/paths";
import { focusRing } from "@/lib/ui";
import { loadRepoGuarded } from "@/store/guardedExits";
import { connectionOrigin, useRemoteSessions } from "@/store/remoteSessions";
import { useRepo } from "@/store/repo";
import { PlusIcon, ServerIcon } from "@/components/ui/icons";
import { ConnectionForm } from "@/components/chrome/overlays/dialogs/open-remote/ConnectionForm";
import { connectionBadges } from "@/components/chrome/overlays/dialogs/open-remote/model";
import { SectionLabel } from "./controls";

const smallButton = cn(
  "h-7 rounded-md px-2.5 text-[12px] text-neutral-600 hover:bg-black/5 disabled:opacity-45 dark:text-neutral-300 dark:hover:bg-white/5",
  focusRing,
);

type ReconnectNotice = { origin: string; name: string; error: string | null };

export function SshConnectionsPanel() {
  const { t } = useTranslation("settings");
  const connections = useRemoteSessions((s) => s.connections);
  const reconnectingOrigins = useRemoteSessions((s) => s.reconnectingOrigins);
  const loadConnections = useRemoteSessions((s) => s.loadConnections);
  const deleteConnection = useRemoteSessions((s) => s.deleteConnection);
  // null: the list; "new": adding; a connection: editing it.
  const [editing, setEditing] = useState<SshConnection | "new" | null>(null);
  const [notice, setNotice] = useState<ReconnectNotice | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadConnections();
  }, [loadConnections]);

  const handleSaved = (saved: SshConnection) => {
    const savedOrigin = connectionOrigin(saved);
    const prevOrigin = editing && editing !== "new" ? connectionOrigin(editing) : null;
    setEditing(null);
    const sessions = useRemoteSessions.getState().byOrigin;
    if (sessions[savedOrigin]?.state === "connected") {
      setNotice({ origin: savedOrigin, name: saved.name, error: null });
    } else if (prevOrigin && prevOrigin !== savedOrigin && sessions[prevOrigin]?.state === "connected") {
      setNotice({ origin: prevOrigin, name: saved.name, error: null });
    } else if (notice && (notice.origin === savedOrigin || notice.origin === prevOrigin)) {
      setNotice(null);
    }
  };

  const runReconnect = async (origin: string) => {
    setNotice((current) => (current?.origin === origin ? { ...current, error: null } : current));
    try {
      await useRemoteSessions.getState().reconnect(origin);
      setNotice((current) => (current?.origin === origin ? null : current));
      const { summary, missingRepo } = useRepo.getState();
      const activePath = summary?.path ?? missingRepo?.path ?? null;
      if (activePath && isRemoteLocator(activePath) && remoteOrigin(activePath) === origin) {
        void loadRepoGuarded(activePath);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setNotice((current) => (current?.origin === origin ? { ...current, error: message } : current));
    }
  };

  if (editing) {
    return (
      <div className="max-w-[520px]">
        <SectionLabel>{editing === "new" ? t("ssh.addSection") : t("ssh.editSection")}</SectionLabel>
        <ConnectionForm
          editing={editing === "new" ? null : editing}
          onSaved={handleSaved}
          onCancel={() => setEditing(null)}
        />
      </div>
    );
  }

  const reconnecting = notice ? Boolean(reconnectingOrigins[notice.origin]) : false;

  return (
    <div className="max-w-[560px]">
      <SectionLabel>{t("ssh.section")}</SectionLabel>
      <p className="mb-4 text-[12.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
        {t("ssh.description")}
      </p>
      {notice && (
        <div className="mb-3 rounded-lg border border-black/10 bg-black/[0.03] px-3 py-2.5 text-[12.5px] dark:border-white/10 dark:bg-white/[0.04]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span role="status" className="text-neutral-700 dark:text-neutral-200">
              {t("ssh.reconnectNotice", { name: notice.name })}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={reconnecting}
                onClick={() => void runReconnect(notice.origin)}
                className={cn(
                  "h-7 rounded-md bg-[var(--accent)] px-2.5 text-[12px] font-medium text-white hover:brightness-110 disabled:opacity-45",
                  focusRing,
                )}
              >
                {reconnecting ? t("ssh.reconnecting") : t("ssh.reconnectNow")}
              </button>
              <button
                type="button"
                disabled={reconnecting}
                onClick={() => setNotice(null)}
                className={smallButton}
              >
                {t("ssh.dismissNotice")}
              </button>
            </div>
          </div>
          {notice.error && (
            <div role="alert" className="mt-2 text-[12px] text-rose-500">
              {notice.error}
            </div>
          )}
        </div>
      )}
      {connections.length > 0 ? (
        <ul aria-label={t("ssh.listAria")} className="rounded-lg border border-black/10 dark:border-white/10">
          {connections.map((c) => {
            const origin = connectionOrigin(c);
            const badges = connectionBadges(c);
            return (
              <li
                key={origin}
                className="flex items-center gap-3 border-b border-black/5 px-3 py-2.5 last:border-b-0 dark:border-white/5"
              >
                <ServerIcon className="h-4 w-4 shrink-0 text-[color:var(--accent)]" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-medium text-neutral-800 dark:text-neutral-100">
                      {c.name}
                    </span>
                    {badges.map((badge) => (
                      <span
                        key={badge}
                        className="shrink-0 rounded bg-black/5 px-1.5 py-0.5 text-[10.5px] font-medium text-neutral-500 dark:bg-white/10 dark:text-neutral-300"
                      >
                        {badge}
                      </span>
                    ))}
                  </div>
                  <div className="truncate text-[11.5px] text-neutral-400">
                    {origin.slice(REMOTE_LOCATOR_PREFIX.length)}
                    {c.identityFile ? ` · ${c.identityFile}` : ""}
                  </div>
                </div>
                <button type="button" className={smallButton} onClick={() => setEditing(c)}>
                  {t("ssh.edit")}
                </button>
                <button
                  type="button"
                  className={smallButton}
                  aria-label={t("ssh.removeAria", { name: c.name })}
                  onClick={() => {
                    setError(null);
                    deleteConnection(origin)
                      .then(() => {
                        setNotice((current) => (current?.origin === origin ? null : current));
                      })
                      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
                  }}
                >
                  {t("ssh.remove")}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="rounded-lg border border-dashed border-black/10 px-4 py-5 text-[12.5px] text-neutral-400 dark:border-white/10">
          {t("ssh.empty")}
        </div>
      )}
      {error && <div className="mt-2 text-[12px] text-rose-500">{error}</div>}
      <button
        type="button"
        onClick={() => setEditing("new")}
        className={cn(
          "mt-3 flex h-8 items-center gap-1.5 rounded-lg border border-black/10 px-3 text-[12.5px] hover:bg-black/5 dark:border-white/10 dark:hover:bg-white/5",
          focusRing,
        )}
      >
        <PlusIcon className="h-3.5 w-3.5" />
        {t("ssh.addButton")}
      </button>
    </div>
  );
}
