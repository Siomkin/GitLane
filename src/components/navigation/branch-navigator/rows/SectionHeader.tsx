import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { ChevronRightIcon } from "@/components/ui/icons";

/** The collapsible group heading in the navigator's "All" view (Branches /
 * Remotes / Worktrees / Tags / Stashes), with the number of items beneath it.
 *
 * It renders as a standalone row, not a wrapper around its rows: the list is
 * virtualized, so headers and rows are siblings in one flat sequence and only
 * the visible slice is mounted. `action` is an optional right-aligned control
 * (the Worktrees group's "Remove detached" sweep), rendered as a sibling of
 * the toggle button so it stays independently interactive without nested buttons. */
export function SectionHeader({
  label,
  count,
  expanded,
  onToggle,
  disabled = false,
  action,
}: {
  label: string;
  count: number;
  expanded: boolean;
  onToggle: () => void;
  disabled?: boolean;
  action?: ReactNode;
}) {
  const { t } = useTranslation("navigation");
  const ariaLabel = disabled
    ? `${label} (${count})`
    : expanded
      ? t("navigator.treeGroup.collapseAriaLabel", { label, count })
      : t("navigator.treeGroup.expandAriaLabel", { label, count });

  return (
    <div className="flex h-7 items-center gap-1.5 px-1">
      <button
        type="button"
        disabled={disabled}
        aria-expanded={expanded}
        aria-label={ariaLabel}
        onClick={onToggle}
        className={cn(
          "flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 text-left transition-colors",
          disabled ? "cursor-default" : "cursor-pointer hover:bg-black/5 dark:hover:bg-white/5",
          focusRing,
        )}
      >
        <ChevronRightIcon
          className={cn(
            "h-3 w-3 shrink-0 text-neutral-400 transition-transform",
            expanded && "rotate-90",
          )}
        />
        <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
          {label}
        </span>
        <span className="shrink-0 text-[10px] font-semibold tabular-nums text-neutral-300 dark:text-neutral-500">
          {count}
        </span>
      </button>
      {action && <span className="ml-auto flex shrink-0 items-center pr-1">{action}</span>}
    </div>
  );
}
