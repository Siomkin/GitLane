import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { NAV_CATEGORIES, type NavCategory } from "./refs";

/** The navigator's left rail: one row per category with its total count. In
 * compact docked mode (`width < 440px`), collapses to a 37px vertical icon rail
 * aligned on the same 5px left / 26px axis as the header pin button, surfacing
 * category name + count via `aria-label` and `title`. The active category gets
 * the accent-soft treatment; picking one clears the search via `onSelect`. */
export function CategorySidebar({
  active,
  counts,
  onSelect,
  compact = false,
}: {
  active: NavCategory;
  counts: Record<NavCategory, number>;
  onSelect: (category: NavCategory) => void;
  compact?: boolean;
}) {
  const { t } = useTranslation("navigation");

  if (compact) {
    return (
      <div className="flex w-[37px] shrink-0 flex-col items-center gap-[3px] border-r border-black/5 bg-black/[0.015] px-[5px] py-1.5 dark:border-white/5 dark:bg-white/[0.02]">
        {NAV_CATEGORIES.map(({ key, Icon }) => {
          const isActive = key === active;
          const label = t(`navigator.categories.${key}`);
          const count = counts[key];
          const accessibleLabel = `${label} (${count})`;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isActive}
              aria-label={accessibleLabel}
              title={accessibleLabel}
              onClick={() => onSelect(key)}
              className={cn(
                "flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-md transition-colors",
                focusRing,
                isActive
                  ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
                  : "text-neutral-500 hover:bg-black/5 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-white/5 dark:hover:text-neutral-100",
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="w-[152px] shrink-0 space-y-0.5 border-r border-black/5 bg-black/[0.015] p-1.5 dark:border-white/5 dark:bg-white/[0.02]">
      {NAV_CATEGORIES.map(({ key, Icon }) => {
        const isActive = key === active;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={isActive}
            onClick={() => onSelect(key)}
            className={cn(
              "flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-[12.5px]",
              focusRing,
              isActive
                ? "bg-[var(--accent-soft)] font-medium text-[color:var(--accent)]"
                : "text-neutral-500 hover:bg-black/5 dark:text-neutral-400 dark:hover:bg-white/5",
            )}
          >
            <Icon className={cn("h-4 w-4 shrink-0", !isActive && "text-neutral-400")} />
            <span className="truncate">{t(`navigator.categories.${key}`)}</span>
            <span className={cn("ml-auto text-[11px]", isActive ? "opacity-70" : "text-neutral-400")}>
              {counts[key]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
