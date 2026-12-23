import { useTranslation } from "react-i18next";
import { ChevronDownIcon } from "@/components/ui/icons";
import { differenceNavStepKeys } from "@/features/review/diff-hunk-nav/shortcuts/differenceShortcut";
import { DiffHunkNavButton } from "./DiffHunkNavButton";

const PREVIOUS_KEYS = differenceNavStepKeys(-1);
const NEXT_KEYS = differenceNavStepKeys(1);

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
  return (
    <div
      role="group"
      aria-label={t("differenceNav.aria")}
      className="flex shrink-0 items-center gap-0.5"
    >
      <DiffHunkNavButton
        label={t("differenceNav.previous")}
        keys={PREVIOUS_KEYS}
        onClick={() => onStep(-1)}
        disabled={disabled}
      >
        <ChevronDownIcon className="h-3.5 w-3.5 rotate-180" />
      </DiffHunkNavButton>
      <DiffHunkNavButton
        label={t("differenceNav.next")}
        keys={NEXT_KEYS}
        onClick={() => onStep(1)}
        disabled={disabled}
      >
        <ChevronDownIcon className="h-3.5 w-3.5" />
      </DiffHunkNavButton>
      {position && position.total > 0 && (
        <span className="ml-1 select-none whitespace-nowrap text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
          {position.current != null ? position.current + 1 : "–"} / {position.total}
        </span>
      )}
    </div>
  );
}
