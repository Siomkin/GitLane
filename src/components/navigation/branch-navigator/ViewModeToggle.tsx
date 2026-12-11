import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { NavViewMode } from "@/store/ui";
import { FolderTreeIcon, ListIcon } from "@/components/ui/icons";

const OPTIONS = [
  { value: NavViewMode.Tree, labelKey: "navigator.viewMode.tree", Icon: FolderTreeIcon },
  { value: NavViewMode.Flat, labelKey: "navigator.viewMode.flat", Icon: ListIcon },
] as const;

/** Compact icon-only Tree / Flat toggle positioned beside the navigator search
 * input. Follows the WAI-ARIA radiogroup roving-tabindex pattern used by
 * `SegmentedControl`. */
export function ViewModeToggle({
  value,
  onChange,
}: {
  value: NavViewMode;
  onChange: (mode: NavViewMode) => void;
}) {
  const { t } = useTranslation("navigation");
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const focusable = Math.max(0, OPTIONS.findIndex((o) => o.value === value));

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const last = OPTIONS.length - 1;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? index === last ? 0 : index + 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? index === 0 ? last : index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    onChange(OPTIONS[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={t("navigator.viewMode.ariaLabel")}
      className="flex h-8 shrink-0 items-center gap-0.5 rounded-lg border border-black/10 bg-black/[0.03] p-0.5 dark:border-white/10 dark:bg-white/[0.04]"
    >
      {OPTIONS.map(({ value: optionValue, labelKey, Icon }, index) => {
        const selected = value === optionValue;
        const label = t(labelKey);
        return (
          <button
            key={optionValue}
            type="button"
            role="radio"
            ref={(el) => {
              refs.current[index] = el;
            }}
            aria-checked={selected}
            aria-label={label}
            title={label}
            tabIndex={index === focusable ? 0 : -1}
            onClick={() => onChange(optionValue)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              "grid h-full w-7 cursor-pointer place-items-center rounded-md transition-colors",
              selected
                ? "bg-white text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
                : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100",
              focusRing,
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        );
      })}
    </div>
  );
}
