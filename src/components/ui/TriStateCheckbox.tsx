import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { CheckIcon } from "@/components/ui/icons";

/** A compact checkbox that can also show a partly-checked dash. A real
 * `<button role="checkbox">` so it can sit beside (not inside) a row button.
 * `disabledReason`, when set, blocks the click and becomes the tooltip. */
export function TriStateCheckbox({
  checked,
  label,
  onChange,
  disabledReason,
  className,
  style,
}: {
  checked: boolean | "mixed";
  label: string;
  onChange: () => void;
  disabledReason?: string | null;
  className?: string;
  style?: CSSProperties;
}) {
  const disabled = !!disabledReason;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      title={disabledReason ?? label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange();
      }}
      style={style}
      className={cn(
        "grid h-4 w-4 shrink-0 place-items-center rounded-[5px] border-[1.5px]",
        focusRing,
        // Solid vs tinted, so checked and mixed differ without reading the glyph.
        checked === true
          ? "border-[color:var(--accent)] bg-[var(--accent)] text-white"
          : checked === "mixed"
            ? "border-[color:var(--accent)]/40 bg-[var(--accent)]/10 text-[color:var(--accent)]"
            : "border-black/45 bg-transparent hover:border-[color:var(--accent)] hover:bg-[var(--accent)]/10 dark:border-white/45",
        disabled && "cursor-not-allowed opacity-45",
        className,
      )}
    >
      {checked === true && <CheckIcon className="h-3 w-3" />}
      {checked === "mixed" && <span aria-hidden className="h-0.5 w-2 rounded bg-current" />}
    </button>
  );
}
