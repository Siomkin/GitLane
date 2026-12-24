import { useTranslation } from "react-i18next";
import { RefreshIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { defaultRemoteName } from "@/lib/remotes/remoteAccounts";
import { RemoteTagsProbeStatus } from "@/lib/tagRemoteStatus";
import { focusRing } from "@/lib/ui";
import { useRepo } from "@/store/repo";

/** Manual refresh trigger for remote tag status, placed on the Tags section
 * header (`All` view) and atop the dedicated `Tags` category tab. */
export function TagRemoteRefreshButton({ showLabel = false }: { showLabel?: boolean }) {
  const { t } = useTranslation("navigation");
  const remotes = useRepo((s) => s.remotes);
  const loading = useRepo((s) => s.remoteTags.status === RemoteTagsProbeStatus.Loading);
  const refreshRemoteTags = useRepo((s) => s.refreshRemoteTags);

  if (remotes.length === 0) return null;
  const remote = defaultRemoteName(remotes);

  return (
    <button
      type="button"
      disabled={loading}
      title={t("navigator.refreshTagStatusTitle", { remote })}
      aria-label={t("navigator.refreshTagStatusAriaLabel", { remote })}
      onClick={() => void refreshRemoteTags({ force: true })}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded px-1 py-0.5 text-[10px] font-medium text-neutral-400 transition-colors hover:bg-black/5 hover:text-neutral-600 disabled:opacity-50 dark:hover:bg-white/5 dark:hover:text-neutral-200",
        focusRing,
      )}
    >
      <RefreshIcon className={cn("h-3 w-3", loading && "animate-spin")} />
      {showLabel && <span>{t("navigator.refreshTagStatusButton")}</span>}
    </button>
  );
}
