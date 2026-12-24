// A pill track of mutually exclusive options: a `radiogroup` of `role="radio"`
// buttons with roving focus, where the arrow keys move and select (WAI-ARIA
// radio group). Used by Settings for one-of-few choices (theme, density, the
// Connect GitHub method switch), and as an icon-only toggle in tight toolbars.

import { useRef } from "react";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  /** Accessible name and tooltip, for a label that is only an icon. */
  name?: string;
}

const VARIANTS = {
  text: {
    track: "gap-1 rounded-lg bg-black/[0.06] p-1 dark:bg-white/[0.06]",
    option: "flex-1 rounded-md px-2 py-1.5 text-[13px] font-semibold",
  },
  icon: {
    track:
      "h-8 shrink-0 items-center gap-0.5 rounded-lg border border-black/10 bg-black/[0.03] p-0.5 dark:border-white/10 dark:bg-white/[0.04]",
    option: "grid h-full w-7 cursor-pointer place-items-center rounded-md transition-colors",
  },
} as const;

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
  variant = "text",
  disabled = false,
}: {
  /** `null` leaves every option unselected. */
  value: T | null;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  /** Extra track classes, e.g. a max width. */
  className?: string;
  /** `icon` is a compact square per option; give each one a `name`. */
  variant?: keyof typeof VARIANTS;
  disabled?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // With nothing selected, the first option still takes Tab focus.
  const focusable = Math.max(0, options.findIndex((o) => o.value === value));

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (disabled) return;
    const last = options.length - 1;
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
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      className={cn(
        "flex",
        VARIANTS[variant].track,
        disabled && "opacity-45",
        className,
      )}
    >
      {options.map((option, index) => {
        const selected = value === option.value;
        return (
          <button
            type="button"
            role="radio"
            disabled={disabled}
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            aria-checked={selected}
            aria-label={option.name}
            title={option.name}
            tabIndex={index === focusable ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              VARIANTS[variant].option,
              selected
                ? "bg-white text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
                : "text-neutral-500 enabled:hover:text-neutral-800 dark:text-neutral-400 dark:enabled:hover:text-neutral-100",
              focusRing,
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
