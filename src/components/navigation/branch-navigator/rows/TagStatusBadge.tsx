import { useTranslation } from "react-i18next";
import { CloudIcon, CloudOffIcon, WarningIcon } from "@/components/ui/icons";
import { classifyTagRemoteStatus, TagRemoteStatus } from "@/lib/tagRemoteStatus";
import { useRepo } from "@/store/repo";

/** Compact trailing remote-presence indicator for `RowKind.Tag` rows in the
 * branch navigator. Only mounted on tag rows, subscribing to primitive values
 * so non-tag rows never re-render when `remoteTags` updates. */
export function TagStatusBadge({
  name,
  refOid,
  commitOid,
}: {
  name: string;
  refOid?: string;
  commitOid?: string;
}) {
  const { t } = useTranslation("navigation");
  const status = useRepo((s) =>
    classifyTagRemoteStatus(name, refOid, commitOid, s.remoteTags),
  );
  const remote = useRepo((s) => s.remoteTags.remote ?? "origin");

  if (status === TagRemoteStatus.Unknown) return null;

  if (status === TagRemoteStatus.Synced) {
    return (
      <span
        data-tag-status="synced"
        title={t("navigator.tagStatus.synced", { remote })}
        aria-label={t("navigator.tagStatus.synced", { remote })}
        className="flex shrink-0 items-center text-[color:var(--pill-remote-text)] opacity-80"
      >
        <CloudIcon strokeWidth={1.8} className="h-3 w-3" />
      </span>
    );
  }

  if (status === TagRemoteStatus.LocalOnly) {
    return (
      <span
        data-tag-status="localOnly"
        title={t("navigator.tagStatus.localOnly", { remote })}
        aria-label={t("navigator.tagStatus.localOnly", { remote })}
        className="flex shrink-0 items-center text-amber-600/80 dark:text-amber-400/80"
      >
        <CloudOffIcon strokeWidth={1.8} className="h-3 w-3" />
      </span>
    );
  }

  return (
    <span
      data-tag-status="diverged"
      title={t("navigator.tagStatus.diverged", { remote })}
      aria-label={t("navigator.tagStatus.diverged", { remote })}
      className="flex shrink-0 items-center text-amber-600 dark:text-amber-400"
    >
      <WarningIcon strokeWidth={1.8} className="h-3 w-3" />
    </span>
  );
}
