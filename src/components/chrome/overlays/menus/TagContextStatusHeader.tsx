import { useTranslation } from "react-i18next";
import { CloudIcon, CloudOffIcon, RefreshIcon, WarningIcon } from "@/components/ui/icons";
import { InlineSpinner } from "@/components/ui/Loading";
import {
  classifyTagRemoteStatus,
  RemoteTagsProbeStatus,
  TagRemoteStatus,
} from "@/lib/tagRemoteStatus";
import { focusRing } from "@/lib/ui";
import { useRepo } from "@/store/repo";

/** Status header block rendered in `TagContextMenu`'s `heading` slot. */
export function TagContextStatusHeader({
  name,
  sha,
  refOid,
  defaultRemote,
}: {
  name: string;
  sha: string;
  refOid: string;
  defaultRemote: string;
}) {
  const { t } = useTranslation("navigation");
  const remoteTags = useRepo((s) => s.remoteTags);
  const refreshRemoteTags = useRepo((s) => s.refreshRemoteTags);
  const remote = remoteTags.remote ?? defaultRemote;
  const status = classifyTagRemoteStatus(name, refOid, sha, remoteTags);

  if (remoteTags.status === RemoteTagsProbeStatus.Loading) {
    return (
      <div className="flex items-center gap-2 py-0.5 text-[11.5px] text-neutral-500 dark:text-neutral-400">
        <InlineSpinner className="h-3 w-3 shrink-0" />
        <span className="truncate">{t("menus.tag.statusChecking", { remote })}</span>
      </div>
    );
  }

  if (remoteTags.status === RemoteTagsProbeStatus.Error) {
    return (
      <div className="flex items-center justify-between gap-2 py-0.5 text-[11.5px] text-neutral-500 dark:text-neutral-400">
        <span className="flex min-w-0 items-center gap-1.5">
          <CloudOffIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t("menus.tag.statusUnavailable", { remote })}</span>
        </span>
        <button
          type="button"
          onClick={() => void refreshRemoteTags({ force: true })}
          className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--accent)] hover:bg-[var(--accent-soft)] ${focusRing}`}
        >
          {t("menus.tag.retryStatus")}
        </button>
      </div>
    );
  }

  const refreshBtn = (
    <button
      type="button"
      title={t("menus.tag.refreshStatus")}
      aria-label={t("menus.tag.refreshStatus")}
      onClick={() => void refreshRemoteTags({ force: true })}
      className={`grid h-5 w-5 shrink-0 place-items-center rounded text-neutral-400 hover:bg-black/5 hover:text-neutral-600 dark:hover:bg-white/10 dark:hover:text-neutral-200 ${focusRing}`}
    >
      <RefreshIcon className="h-3 w-3" />
    </button>
  );

  if (status === TagRemoteStatus.Diverged) {
    return (
      <div className="space-y-1 py-0.5">
        <div className="flex items-center justify-between gap-2 text-[11.5px] font-medium text-amber-700 dark:text-amber-300">
          <span className="flex min-w-0 items-center gap-1.5">
            <WarningIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t("menus.tag.statusDiverged", { remote })}</span>
          </span>
          {refreshBtn}
        </div>
        <p className="text-[11px] leading-4 text-neutral-500 dark:text-neutral-400">
          {t("menus.tag.statusDivergedHint", { remote })}
        </p>
      </div>
    );
  }

  if (status === TagRemoteStatus.Synced) {
    return (
      <div className="flex items-center justify-between gap-2 py-0.5 text-[11.5px] text-neutral-600 dark:text-neutral-300">
        <span className="flex min-w-0 items-center gap-1.5">
          <CloudIcon className="h-3.5 w-3.5 shrink-0 text-[color:var(--pill-remote-text)]" />
          <span className="truncate">{t("menus.tag.statusSynced", { remote })}</span>
        </span>
        {refreshBtn}
      </div>
    );
  }

  if (status === TagRemoteStatus.LocalOnly) {
    return (
      <div className="flex items-center justify-between gap-2 py-0.5 text-[11.5px] text-amber-700 dark:text-amber-300">
        <span className="flex min-w-0 items-center gap-1.5">
          <CloudOffIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t("menus.tag.statusLocalOnly", { remote })}</span>
        </span>
        {refreshBtn}
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-2 py-0.5 text-[11.5px] text-neutral-500 dark:text-neutral-400">
      <span className="flex min-w-0 items-center gap-1.5">
        <CloudIcon className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{t("menus.tag.statusUnknown", { remote })}</span>
      </span>
      {refreshBtn}
    </div>
  );
}
