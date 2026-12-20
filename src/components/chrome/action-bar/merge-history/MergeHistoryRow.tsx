import { useTranslation } from "react-i18next";
import { MergeStepKind, type MergeHistoryStep } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatUnixDate } from "@/lib/i18n";
import { relativeTimeOrDate } from "@/lib/relativeTime";
import { focusRing } from "@/lib/ui";
import { FastForwardIcon, UndoIcon, RedoIcon } from "@/components/ui/icons";
import type { MergeHistoryRowView } from "./model";

export interface MergeHistoryRowProps {
  row: MergeHistoryRowView;
  highlighted: boolean;
  disabled: boolean;
  onSelect: (step: MergeHistoryStep, isActive: boolean) => void;
}

export const MergeHistoryRow = ({
  row,
  highlighted,
  disabled,
  onSelect,
}: MergeHistoryRowProps) => {
  const { t } = useTranslation("chrome");
  const { step, branch, isActive, actionable, unavailableReason, targetShort } = row;
  const rowDisabled = disabled || !actionable;
  const kindLabel =
    step.kind === MergeStepKind.FastForward
      ? t("mergeHistory.row.fastForward")
      : t("mergeHistory.row.mergeCommit");
  const timeText = relativeTimeOrDate(step.timestamp);
  const fullTimeText = formatUnixDate(step.timestamp, "dateTime") || undefined;

  return (
    <button
      type="button"
      disabled={rowDisabled}
      onClick={() => onSelect(step, isActive)}
      title={
        unavailableReason ??
        t(
          isActive ? "mergeHistory.row.backHint" : "mergeHistory.row.forwardHint",
          { shortOid: targetShort },
        )
      }
      className={cn(
        "flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors",
        focusRing,
        highlighted && actionable
          ? "border-[color:var(--accent)]/30 bg-black/[0.04] hover:bg-black/[0.06] dark:bg-white/[0.06] dark:hover:bg-white/[0.08]"
          : "border-transparent hover:bg-black/[0.04] dark:hover:bg-white/[0.05]",
        rowDisabled && "cursor-not-allowed opacity-55 hover:bg-transparent dark:hover:bg-transparent",
      )}
    >
      <span
        className={cn(
          "mt-0.5 grid h-6 w-6 flex-none place-items-center rounded-md",
          !actionable
            ? "bg-black/[0.05] text-neutral-400 dark:bg-white/[0.05]"
            : isActive && step.kind === MergeStepKind.MergeCommit
              ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
              : isActive
                ? "bg-black/[0.05] text-neutral-600 dark:bg-white/[0.06] dark:text-neutral-300"
                : "bg-amber-500/15 text-amber-600 dark:text-amber-400",
        )}
      >
        {isActive ? (
          step.kind === MergeStepKind.FastForward ? (
            <FastForwardIcon className="h-3.5 w-3.5" />
          ) : (
            <UndoIcon className="h-3.5 w-3.5" />
          )
        ) : (
          <RedoIcon className="h-3.5 w-3.5" />
        )}
      </span>

      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-[12.5px] font-medium text-neutral-900 dark:text-neutral-100">
            {step.source} → {branch}
          </span>
          <span
            className={cn(
              "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
              !actionable
                ? "bg-black/[0.06] text-neutral-500 dark:bg-white/[0.07] dark:text-neutral-400"
                : isActive
                  ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
                  : "bg-amber-500/15 text-amber-700 dark:text-amber-400",
            )}
          >
            {!actionable
              ? t("mergeHistory.status.unavailable")
              : isActive
                ? t("mergeHistory.status.active")
                : t("mergeHistory.status.undone")}
          </span>
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-neutral-500 dark:text-neutral-400">
          <span title={fullTimeText}>{timeText}</span>
          <span aria-hidden>·</span>
          <span>{kindLabel}</span>
          <span className="font-mono text-neutral-700 dark:text-neutral-200">{step.afterShort}</span>
        </span>
        {unavailableReason ? (
          <span className="mt-0.5 block text-[11px] text-neutral-400">{unavailableReason}</span>
        ) : highlighted ? (
          <span className="mt-0.5 block text-[11px] font-medium text-[color:var(--accent)]">
            {t(
              isActive ? "mergeHistory.row.backHint" : "mergeHistory.row.forwardHint",
              { shortOid: targetShort },
            )}
          </span>
        ) : null}
      </span>
    </button>
  );
};
