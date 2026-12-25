import { useTranslation } from "react-i18next";
import type { MergeConflictPreview } from "@/lib/api";
import { cn } from "@/lib/cn";

/** One-glance outcome of a merge dry run: clean, `N files · M conflicts`, or
 * unavailable. */
export function MergePreviewPill({ preview }: { preview: MergeConflictPreview }) {
  const { t } = useTranslation("conflicts");
  const { available, conflicts, truncated } = preview;
  const count = conflicts.length;
  const regions = conflicts.reduce((sum, file) => sum + file.regions, 0);

  const label = !available
    ? t("mergePreview.unavailable")
    : count === 0
      ? t("mergePreview.clean")
      : truncated
        ? t("mergePreview.filesPlus", { count })
        : regions === 0
          ? // Only binary or modify/delete conflicts: "0 conflicts" would read as clean.
            t("mergePreview.wouldConflict", { count })
          : `${t("mergePreview.files", { count })} · ${t("mergePreview.conflicts", { count: regions })}`;

  return (
    <span
      title={label}
      className={cn(
        "min-w-0 truncate rounded-full px-2 py-0.5 text-[11px] font-semibold",
        !available
          ? "bg-black/5 text-neutral-500 dark:bg-white/5 dark:text-neutral-400"
          : count === 0
            ? "bg-[var(--nf-success-soft)] text-[color:var(--nf-success)]"
            : "bg-[var(--nf-warning-soft)] text-[color:var(--nf-warning)]",
      )}
    >
      {label}
    </span>
  );
}
