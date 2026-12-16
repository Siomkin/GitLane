import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { isMac } from "@/lib/platform";
import { formatKeys, type ShortcutKeys } from "@/lib/shortcuts";
import { focusRing } from "@/lib/ui";

const BUTTON_CLASS = cn(
  "grid h-7 w-7 shrink-0 place-items-center rounded-md text-neutral-500 hover:bg-black/5 hover:text-neutral-800 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/10 dark:hover:text-neutral-100",
  focusRing,
);

/** Single compact 28×28 icon button for difference navigation with its
 * platform-formatted shortcut tooltip. */
export function DiffHunkNavButton({
  label,
  keys,
  onClick,
  disabled,
  children,
}: {
  label: string;
  keys: ShortcutKeys;
  onClick: () => void;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={`${label} (${formatKeys(keys, isMac)})`}
      onClick={onClick}
      disabled={disabled}
      className={BUTTON_CLASS}
    >
      {children}
    </button>
  );
}
