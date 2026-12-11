import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import type { NavViewMode } from "@/store/ui";
import { CloseIcon, PinFilledIcon, PinIcon, SearchIcon } from "@/components/ui/icons";
import { ViewModeToggle } from "./ViewModeToggle";

export interface NavigatorHeaderProps {
  pinned: boolean;
  onTogglePin: () => void;
  filter: string;
  onFilterChange: (value: string) => void;
  placeholder: string;
  countLabel: string;
  viewMode: NavViewMode;
  onViewModeChange: (mode: NavViewMode) => void;
  autoFocus: boolean;
  compact: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
}

/** Top header for the branch navigator: borderless ghost thumbtack pin toggle
 * (aligned on the same 5px left / 26px axis as the compact icon rail below),
 * search input with match count and inline clear button, and the Tree/Flat
 * view-mode toggle. */
export function NavigatorHeader({
  pinned,
  onTogglePin,
  filter,
  onFilterChange,
  placeholder,
  countLabel,
  viewMode,
  onViewModeChange,
  autoFocus,
  compact,
  inputRef,
}: NavigatorHeaderProps) {
  const { t } = useTranslation("navigation");

  return (
    <div
      className={cn(
        "flex h-12 shrink-0 items-center gap-1.5 border-b border-black/5 dark:border-white/5",
        compact ? "pl-[5px] pr-2" : "pl-2 pr-2.5",
      )}
    >
      <button
        type="button"
        onClick={onTogglePin}
        aria-pressed={pinned}
        aria-label={t(pinned ? "navigator.unpinSidebar" : "navigator.pinSidebar")}
        title={t(pinned ? "navigator.unpinSidebarTitle" : "navigator.pinSidebarTitle")}
        className={cn(
          "inline-flex h-[26px] w-[26px] shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-700/80 dark:hover:text-neutral-100",
          focusRing,
        )}
      >
        {pinned ? (
          <PinFilledIcon className="h-3.5 w-3.5" />
        ) : (
          <PinIcon className="h-3.5 w-3.5" />
        )}
      </button>

      <div
        className={cn(
          "flex h-8 min-w-0 flex-1 items-center rounded-lg border border-black/10 bg-black/[0.03] text-[13px] focus-within:border-[color:var(--accent)] dark:border-white/10 dark:bg-white/[0.04]",
          compact ? "gap-1.5 px-2" : "gap-2 px-2.5",
        )}
      >
        <SearchIcon
          className={cn(
            "shrink-0 text-neutral-400",
            compact ? "h-[13px] w-[13px]" : "h-3.5 w-3.5",
          )}
        />
        <input
          ref={inputRef}
          autoFocus={autoFocus}
          value={filter}
          onChange={(e) => onFilterChange(e.target.value)}
          placeholder={placeholder}
          className="min-w-0 flex-1 border-none bg-transparent text-neutral-800 outline-none placeholder:text-neutral-400 dark:text-neutral-100"
        />
        {countLabel !== "" && (
          <span className="shrink-0 whitespace-nowrap text-[11px] text-neutral-400">
            {countLabel}
          </span>
        )}
        {filter !== "" && (
          <button
            type="button"
            title={t("navigator.clearSearch")}
            aria-label={t("navigator.clearSearch")}
            className={cn(
              "grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-md text-neutral-400 hover:bg-black/5 dark:hover:bg-white/5",
              focusRing,
            )}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onFilterChange("")}
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <ViewModeToggle value={viewMode} onChange={onViewModeChange} />
    </div>
  );
}
