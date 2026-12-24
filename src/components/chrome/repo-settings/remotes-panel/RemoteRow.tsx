import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import type { ForgeAuthStatus, ForgeProbeResult, RemoteInfo } from "@/lib/api";
import { TrashIcon } from "@/components/ui/icons";
import { ForgeIcon } from "@/components/chrome/forges";
import { effectiveRemoteInfo } from "@/lib/remotes/remoteForge";
import { forgeKindForRemoteProvider, providerSupportsPrs } from "@/lib/remotes/remotes";
import type { RemoteConfigUpdate } from "@/store/repo";
import type { AccountsConnectIntent, AccountsConnectPrefill } from "@/store/ui";
import { RemoteAccountPicker } from "./RemoteAccountPicker";
import { RemoteEditor } from "./RemoteEditor";
import type { PickerAccount } from "./remoteAccountOptions";

const URL_ROW = "flex items-center gap-2 text-[12.5px]";
const URL_KEY = "w-12 shrink-0 text-neutral-400 dark:text-neutral-500";
const URL_VAL = "truncate font-mono text-neutral-600 dark:text-neutral-300";

/** One configured remote: a card showing its name, provider + PR capability, and
 * fetch/push URLs, with an on-demand inline editor and a remove button. */
export const RemoteRow = ({
  remote,
  busy,
  startEditing = false,
  accounts,
  forgeAuth,
  onPickAccount,
  onConnectAccount,
  onProbeForge,
  onSave,
  onRemove,
}: {
  remote: RemoteInfo;
  busy: boolean;
  /** Mount in edit mode and scrolled into view (an "Edit remote URL…" deep link). */
  startEditing?: boolean;
  /** Connected accounts (host-filtered by the picker itself, GL-129). */
  accounts: PickerAccount[];
  forgeAuth: ForgeAuthStatus[];
  onPickAccount: (remote: string, id: string | null) => void;
  onConnectAccount: (
    remote: string,
    intent: AccountsConnectIntent,
    prefill?: AccountsConnectPrefill,
  ) => void;
  onProbeForge: (webUrl: string) => Promise<ForgeProbeResult>;
  /** Resolves true when the remote edits were saved; false keeps edit mode open. */
  onSave: (name: string, payload: RemoteConfigUpdate) => Promise<boolean>;
  onRemove: (remote: RemoteInfo) => void;
}) => {
  const { t } = useTranslation(["settings", "common"]);
  const [editing, setEditing] = useState(startEditing);
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (startEditing) cardRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [startEditing]);

  const info = effectiveRemoteInfo(remote);
  const isGitlab = info.provider === "gitlab";
  const prs = providerSupportsPrs(info.provider);

  return (
    <div ref={cardRef} className="scroll-m-4 rounded-xl border border-black/[0.07] bg-white p-4 dark:border-white/[0.08] dark:bg-neutral-800/50">
      <div className="flex items-center gap-2.5">
        <span className="font-mono text-[14px] font-semibold text-neutral-900 dark:text-white">{remote.name}</span>
        {remote.isDefault && (
          <span className="grid h-5 place-items-center rounded bg-[var(--accent-soft)] px-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[color:var(--accent)]">
            {t("settings:repoSettings.remotes.defaultBadge")}
          </span>
        )}
        <span
          className={cn(
            "inline-flex h-6 items-center gap-1.5 rounded-md border border-black/10 px-2 text-[11.5px] font-medium dark:border-white/10",
            "bg-black/[0.03] text-neutral-600 dark:bg-white/[0.05] dark:text-neutral-300",
          )}
        >
          <ForgeIcon kind={forgeKindForRemoteProvider(info.provider)} className="h-3.5 w-3.5" />
          {info.displayHost ?? info.host ?? t("settings:repoSettings.remotes.unknownHost")}
        </span>
        <span
          title={
            prs
              ? remote.isDefault
                ? t(isGitlab ? "settings:repoSettings.remotes.mrDefaultTitle" : "settings:repoSettings.remotes.prDefaultTitle")
                : t(isGitlab ? "settings:repoSettings.remotes.mrOtherTitle" : "settings:repoSettings.remotes.prOtherTitle")
              : undefined
          }
          className={cn(
            "inline-flex h-6 items-center rounded-md px-2 text-[11.5px] font-medium",
            prs
              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              : "bg-black/[0.04] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400",
          )}
        >
          {/* The default remote is what the PR tab and provider auth follow —
              name it, instead of the ambiguous "PRs on". GitLab speaks MRs. */}
          {prs
            ? isGitlab
              ? remote.isDefault
                ? t("settings:repoSettings.remotes.mrRemote")
                : t("settings:repoSettings.remotes.mrsOn")
              : remote.isDefault
                ? t("settings:repoSettings.remotes.prRemote")
                : t("settings:repoSettings.remotes.prsOn")
            : t("settings:repoSettings.remotes.noPrs")}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {!editing && info.provider === "other" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing(true)}
              className={cn(
                "h-8 rounded-lg border border-black/10 px-2.5 text-[12px] font-semibold text-neutral-700 hover:bg-black/5 disabled:opacity-40 dark:border-white/15 dark:text-neutral-200 dark:hover:bg-white/10",
                focusRing,
              )}
            >
              {t("settings:repoSettings.remotes.setForge")}
            </button>
          )}
          {!editing && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing(true)}
              className={cn(
                "h-8 rounded-lg px-3 text-[12.5px] font-medium text-neutral-600 hover:bg-black/5 disabled:opacity-40 dark:text-neutral-300 dark:hover:bg-white/10",
                focusRing,
              )}
            >
              {t("settings:repoSettings.remotes.edit")}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => onRemove(remote)}
            title={t("settings:repoSettings.remotes.removeTitle", { name: remote.name })}
            aria-label={t("settings:repoSettings.remotes.removeAria", { name: remote.name })}
            className={cn(
              "grid h-8 w-8 place-items-center rounded-lg text-neutral-400 hover:bg-rose-500/10 hover:text-rose-600 disabled:opacity-40 dark:hover:text-rose-400",
              focusRing,
            )}
          >
            <TrashIcon className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!editing ? (
        <div className="mt-2.5 flex flex-col gap-1.5">
          <div className={URL_ROW}>
            <span className={URL_KEY}>{t("settings:repoSettings.remotes.fetch")}</span>
            <span className={URL_VAL}>{remote.fetchUrl || "—"}</span>
          </div>
          <div className={URL_ROW}>
            <span className={URL_KEY}>{t("settings:repoSettings.remotes.push")}</span>
            <span className={URL_VAL}>{remote.pushUrl || "—"}</span>
          </div>
          {remote.webUrlOverride && (
            <div className={URL_ROW}>
              <span className={URL_KEY}>{t("settings:repoSettings.remotes.web")}</span>
              <span className={URL_VAL}>{remote.webUrlOverride}</span>
            </div>
          )}
          <RemoteAccountPicker
            remote={remote}
            accounts={accounts}
            forgeAuth={forgeAuth}
            busy={busy}
            onPick={(id) => onPickAccount(remote.name, id)}
            onConnect={(intent, prefill) => onConnectAccount(remote.name, intent, prefill)}
          />
        </div>
      ) : (
        <RemoteEditor
          remote={remote}
          busy={busy}
          onProbeForge={onProbeForge}
          onSave={onSave}
          onCancel={() => setEditing(false)}
        />
      )}
    </div>
  );
};
