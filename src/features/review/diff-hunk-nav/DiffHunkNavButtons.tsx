import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { isMac } from "@/lib/platform";
import {
  formatKeys,
  shortcutById,
  ShortcutId,
  type ShortcutKeys,
} from "@/lib/shortcuts";
import { focusRing } from "@/lib/ui";
import { ChevronDownIcon } from "@/components/ui/icons";

const buttonClass = cn(
  "grid h-7 w-7 shrink-0 place-items-center rounded-md text-neutral-500 hover:bg-black/5 hover:text-neutral-800 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/10 dark:hover:text-neutral-100",
  focusRing,
);

const DIFFERENCE_NAV = shortcutById(ShortcutId.DifferenceNav);

function keysForStep(step: 1 | -1): ShortcutKeys {
  const { code, label: _label, ...modifiers } = DIFFERENCE_NAV.keys;
  const codes = Array.isArray(code) ? code : [code];
  return {
    ...modifiers,
    code: step === -1 ? (codes[0] ?? "ArrowUp") : (codes[1] ?? codes[0] ?? "ArrowDown"),
  };
}

function NavButton({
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
      className={buttonClass}
    >
      {children}
    </button>
  );
}

/** Compact previous / next difference buttons with shortcut tooltips derived
 * from the central shortcut registry, plus an optional `current / total`
 * indicator for dedicated diff toolbars. */
export function DiffHunkNavButtons({
  onStep,
  disabled = false,
  position,
}: {
  onStep: (step: 1 | -1) => void;
  disabled?: boolean;
  /** Optional 0-based current index and total count to display beside the buttons. */
  position?: { current: number | null; total: number };
}) {
  const { t } = useTranslation("review");
  const previousKeys = keysForStep(-1);
  const nextKeys = keysForStep(1);
  return (
    <div
      role="group"
      aria-label={t("differenceNav.aria")}
      className="flex shrink-0 items-center gap-0.5"
    >
      <NavButton
        label={t("differenceNav.previous")}
        keys={previousKeys}
        onClick={() => onStep(-1)}
        disabled={disabled}
      >
        <ChevronDownIcon className="h-3.5 w-3.5 rotate-180" />
      </NavButton>
      <NavButton
        label={t("differenceNav.next")}
        keys={nextKeys}
        onClick={() => onStep(1)}
        disabled={disabled}
      >
        <ChevronDownIcon className="h-3.5 w-3.5" />
      </NavButton>
      {position && position.total > 0 && (
        <span className="ml-1 select-none text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
          {position.current != null ? position.current + 1 : "–"} / {position.total}
        </span>
      )}
    </div>
  );
}
