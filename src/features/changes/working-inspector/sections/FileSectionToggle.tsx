import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { ChevronRightIcon } from "@/components/ui/icons";

/** The chevron, title and file count that collapse one section of the working
 * changes list. */
export function FileSectionToggle({
  title,
  shownCount,
  totalCount,
  expanded,
  locked = false,
  onToggle,
  className,
}: {
  title: string;
  shownCount: number;
  /** Unfiltered size — differs from `shownCount` while filtering. */
  totalCount: number;
  expanded: boolean;
  /** Held open (while filtering), so it can't be collapsed. */
  locked?: boolean;
  onToggle?: () => void;
  className?: string;
}) {
  const { t } = useTranslation("changes");
  const count = shownCount !== totalCount ? `${shownCount} / ${totalCount}` : String(totalCount);
  const label = locked
    ? `${title} (${count})`
    : expanded
      ? t("workingInspector.collapseSectionAria", { title, count })
      : t("workingInspector.expandSectionAria", { title, count });
  return (
    <button
      type="button"
      disabled={locked}
      aria-expanded={expanded}
      aria-label={label}
      onClick={onToggle}
      className={cn(
        "flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 text-left transition-colors",
        locked ? "cursor-default" : "cursor-pointer hover:bg-black/5 dark:hover:bg-white/5",
        focusRing,
        className,
      )}
    >
      <ChevronRightIcon
        className={cn("h-3 w-3 shrink-0 text-neutral-400 transition-transform", expanded && "rotate-90")}
      />
      <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
        {title} ({count})
      </span>
    </button>
  );
}
