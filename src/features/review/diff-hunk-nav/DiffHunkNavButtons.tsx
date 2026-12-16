import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { isMac } from "@/lib/platform";
import { formatKeys, keysParts, type ShortcutKeys } from "@/lib/shortcuts";
import { focusRing } from "@/lib/ui";
import { ChevronDownIcon } from "@/components/ui/icons";
import { ShortcutHint } from "@/components/ui/ShortcutHint";

const buttonClass = cn(
  "flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-neutral-500 hover:bg-black/5 hover:text-neutral-800 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/10 dark:hover:text-neutral-100",
  focusRing,
);

const keysForStep = (step: 1 | -1): ShortcutKeys => ({
  alt: true,
  code: step === -1 ? "ArrowUp" : "ArrowDown",
});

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
      <ShortcutHint keys={keysParts(keys, isMac)} />
    </button>
  );
}

/** Previous / next hunk buttons with their Alt+↑ / Alt+↓ key-cap hints. */
export function DiffHunkNavButtons({
  onStep,
  disabled = false,
}: {
  onStep: (step: 1 | -1) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation("review");
  const previousKeys = keysForStep(-1);
  const nextKeys = keysForStep(1);
  return (
    <div role="group" aria-label={t("differenceNav.aria")} className="flex shrink-0 items-center gap-0.5">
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
    </div>
  );
}
