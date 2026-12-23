// The open file's bottom bar: what is left to do, and the button that stages it.

import { useTranslation } from "react-i18next";
import { AlertCircleIcon, CheckIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";

const BAR =
  "flex shrink-0 flex-wrap items-center gap-3 border-t border-black/5 bg-white px-4 py-2.5 dark:border-white/5 dark:bg-neutral-800";
const SECONDARY = cn(
  "h-7 rounded-md border border-black/10 px-2.5 text-[11px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
  focusRing,
);

/** Whole-file conflicts can't be merged line by line, but a user who resolved
 * the file in an external tool still needs to stage that worktree copy, or to
 * undo a wrong side pick once it is staged. */
export const WholeFileFooter = ({
  staged,
  onUnstage,
  onMarkResolved,
}: {
  staged: boolean;
  onUnstage: () => void;
  onMarkResolved: () => void;
}) => {
  const { t } = useTranslation("conflicts");
  return (
    <div className={BAR}>
      <span className="text-[12.5px] text-neutral-500 dark:text-neutral-400">
        {staged ? t("editor.footer.staged") : t("editor.wholeFile.resolvedExternally")}
      </span>
      <button type="button" onClick={staged ? onUnstage : onMarkResolved} className={cn("ml-auto", SECONDARY)}>
        {staged ? t("editor.unstage") : t("editor.stageCurrentVersion")}
      </button>
    </div>
  );
};

export const TextFooter = ({
  decided,
  total,
  pending,
  resolved,
  malformed,
  staged,
  autoNext,
  hasNext,
  onToggleAutoNext,
  onUnstage,
  onMarkResolved,
}: {
  decided: number;
  total: number;
  /** One-side changes that still hold staging back. */
  pending: number;
  resolved: boolean;
  malformed: boolean;
  staged: boolean;
  autoNext: boolean;
  /** Another file is waiting after this one. */
  hasNext: boolean;
  onToggleAutoNext: () => void;
  onUnstage: () => void;
  onMarkResolved: () => void;
}) => {
  const { t } = useTranslation("conflicts");
  const label = malformed
    ? t("editor.footer.malformed")
    : staged
      ? t("editor.footer.staged")
      : resolved
        ? t("editor.footer.ready")
        : t("editor.footer.progress", { decided, count: total });
  return (
    <div className={BAR}>
      <span
        className={cn(
          "grid h-5 w-5 shrink-0 place-items-center rounded-full",
          resolved
            ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
            : "bg-amber-100 text-amber-600 dark:bg-amber-400/15 dark:text-amber-300",
        )}
      >
        {resolved ? <CheckIcon strokeWidth="2.5" className="h-3.5 w-3.5" /> : <AlertCircleIcon strokeWidth="2" className="h-3.5 w-3.5" />}
      </span>
      <span className="text-[12.5px] text-neutral-600 dark:text-neutral-300">
        {label}
        {pending > 0 && !staged && !malformed && (
          <span className="text-neutral-500 dark:text-neutral-400"> · {t("editor.footer.pending", { count: pending })}</span>
        )}
      </span>
      <div className="ml-auto flex items-center gap-3">
        {staged ? (
          <button type="button" onClick={onUnstage} className={SECONDARY}>
            {t("editor.unstage")}
          </button>
        ) : (
          <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-neutral-600 dark:text-neutral-300">
            <input type="checkbox" checked={autoNext} onChange={onToggleAutoNext} className="accent-[var(--accent)]" />
            {t("editor.autoNext")}
          </label>
        )}
        <button
          type="button"
          onClick={onMarkResolved}
          disabled={!resolved || staged}
          className={cn(
            "h-7 rounded-md px-2.5 text-[11px] font-medium",
            focusRing,
            !resolved || staged
              ? "cursor-not-allowed bg-black/[0.06] text-neutral-400 dark:bg-white/10"
              : "bg-[var(--accent)] text-white hover:brightness-110",
          )}
        >
          {staged
            ? t("editor.staged")
            : autoNext && hasNext
              ? t("editor.markResolvedAndNext")
              : t("editor.markResolvedAndStage")}
        </button>
      </div>
    </div>
  );
};
