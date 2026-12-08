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
import { PlusIcon, RefreshIcon, ServerIcon } from "@/components/ui/icons";
import { ConnectionForm } from "@/components/chrome/overlays/dialogs/open-remote/ConnectionForm";
import { connectionBadges } from "@/components/chrome/overlays/dialogs/open-remote/model";
import { ConnectedBadge, EnvInitBadges } from "@/components/chrome/overlays/dialogs/open-remote/SshConnectionBadges";
import { SectionLabel } from "./controls";

const smallButton = cn(
  "h-7 rounded-md px-2.5 text-[12px] text-neutral-600 hover:bg-black/5 disabled:opacity-45 dark:text-neutral-300 dark:hover:bg-white/5",
  focusRing,
);

type ReconnectNotice = { origin: string; name: string; error: string | null };

export function SshConnectionsPanel() {
  const { t } = useTranslation("settings");
  const connections = useRemoteSessions((s) => s.connections);
  const byOrigin = useRemoteSessions((s) => s.byOrigin);
  const reconnectingOrigins = useRemoteSessions((s) => s.reconnectingOrigins);
  const loadConnections = useRemoteSessions((s) => s.loadConnections);
  const deleteConnection = useRemoteSessions((s) => s.deleteConnection);
  const openPaths = useRepo((s) => s.openPaths);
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
    const editingOrigin = editing !== "new" ? connectionOrigin(editing) : "";
    const isEditingConnected = Boolean(editingOrigin && byOrigin[editingOrigin]?.state === "connected");
    return (
      <div className="w-full">
        <div className="flex items-center justify-between gap-2">
          <SectionLabel className="mb-0">
            {editing === "new" ? t("ssh.addSection") : t("ssh.editSection")}
          </SectionLabel>
          {isEditingConnected && <ConnectedBadge />}
        </div>
        <ConnectionForm
          editing={editing === "new" ? null : editing}
          onSaved={handleSaved}
          onCancel={() => setEditing(null)}
        />
      </div>
    );
  }

  const reconnecting = notice ? Boolean(reconnectingOrigins[notice.origin]) : false;
  const noticeTabCount = notice
    ? openPaths.filter((p) => isRemoteLocator(p) && remoteOrigin(p) === notice.origin).length
    : 0;

  return (
    <div className="w-full">
      <SectionLabel>{t("ssh.section")}</SectionLabel>
      <p className="mb-4 text-[12.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
        {t("ssh.description")}
      </p>
      {notice && (
        <div className="mb-4 rounded-xl border border-[color:var(--accent)]/35 bg-[var(--accent-soft)] px-4 py-3 text-[12.5px]">
          <div className="flex flex-wrap items-center gap-3">
            <RefreshIcon className="h-4 w-4 shrink-0 self-start mt-0.5 text-[color:var(--accent)]" />
            <div role="status" className="min-w-0 flex-1">
              <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                {t("ssh.reconnectTitle", { name: notice.name })}
              </div>
              <div className="mt-0.5 leading-relaxed text-neutral-600 dark:text-neutral-300">
                {noticeTabCount > 0
                  ? t("ssh.reconnectNoticeWithTabs", { count: noticeTabCount })
                  : t("ssh.reconnectNotice")}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={reconnecting}
                onClick={() => void runReconnect(notice.origin)}
                className={cn(
                  "h-8 rounded-lg bg-[var(--accent)] px-3 text-[12px] font-medium text-white hover:brightness-110 disabled:opacity-45",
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
            <div role="alert" className="mt-2 pl-7 text-[12px] text-rose-600 dark:text-rose-400">
              {notice.error}
            </div>
          )}
        </div>
      )}
      {connections.length > 0 ? (
        <ul
          aria-label={t("ssh.listAria")}
          className="divide-y divide-black/[0.06] rounded-xl border border-black/10 bg-black/[0.015] dark:divide-white/[0.06] dark:border-white/10 dark:bg-white/[0.02]"
        >
          {connections.map((c) => {
            const origin = connectionOrigin(c);
            const badges = connectionBadges(c);
            const connected = byOrigin[origin]?.state === "connected";
            return (
              <li key={origin} className="flex items-center gap-3 px-4 py-3">
                <ServerIcon className="h-4 w-4 shrink-0 text-[color:var(--accent)]" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13.5px] font-semibold text-neutral-800 dark:text-neutral-100">
                      {c.name}
                    </span>
                    {connected && <ConnectedBadge />}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11.5px] text-neutral-500 dark:text-neutral-400">
                    {origin.slice(REMOTE_LOCATOR_PREFIX.length)}
                    {c.identityFile ? ` · ${c.identityFile}` : ""}
                  </div>
                  <EnvInitBadges badges={badges} />
                </div>
                <div className="flex shrink-0 items-center gap-1">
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
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="rounded-xl border border-dashed border-black/10 px-4 py-5 text-[12.5px] text-neutral-400 dark:border-white/10">
          {t("ssh.empty")}
        </div>
      )}
      {error && <div className="mt-2 text-[12px] text-rose-500">{error}</div>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setEditing("new")}
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-lg border border-black/10 bg-black/[0.02] px-3 text-[12.5px] font-medium text-neutral-700 hover:bg-black/5 dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-200 dark:hover:bg-white/[0.07]",
            focusRing,
          )}
        >
          <PlusIcon className="h-3.5 w-3.5" />
          {t("ssh.addButton")}
        </button>
        <span className="font-mono text-[11px] text-neutral-400 dark:text-neutral-500">
          {t("ssh.storageHint")}
        </span>
      </div>
    </div>
  );
}
