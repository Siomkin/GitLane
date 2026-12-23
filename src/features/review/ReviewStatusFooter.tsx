import { useTranslation } from "react-i18next";
import { AlertCircleIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { DiffWhitespace, focusRing } from "@/lib/ui";
import { useRepo } from "@/store/repo";

/** Every notice about a single-file diff in one bar below it, with at most one
 * action. Renders nothing when there is nothing to say. */
export function ReviewStatusFooter({
  notices,
  onShowFull,
  whitespaceIgnored = false,
  needsChangesMode = false,
}: {
  /** Shown in order, repeats once; empty entries are skipped. */
  notices: (string | null | undefined | false)[];
  /** Reload the truncated diff on screen. First pick for the action, because
   * nothing else in the view offers it. */
  onShowFull?: () => void;
  /** Ignored whitespace is what holds staging back. */
  whitespaceIgnored?: boolean;
  /** Staging is only offered in `Changes` mode. */
  needsChangesMode?: boolean;
}) {
  const { t } = useTranslation("review");
  const setDiffWhitespace = useRepo((s) => s.setDiffWhitespace);
  const setDiffWholeFile = useRepo((s) => s.setDiffWholeFile);
  const shown = [...new Set(notices.filter((n): n is string => !!n))];
  if (shown.length === 0) return null;

  const action = onShowFull
    ? { label: t("diff.showFullDiff"), onClick: onShowFull }
    : whitespaceIgnored
      ? { label: t("header.whitespace.none"), onClick: () => setDiffWhitespace(DiffWhitespace.None) }
      : needsChangesMode
        ? { label: t("diff.switchToChanges"), onClick: () => setDiffWholeFile(false) }
        : null;

  return (
    <div
      data-testid="review-status-footer"
      className="flex min-h-9 flex-none items-center gap-2 border-t border-black/5 px-4 py-1 text-[12px] text-neutral-500 dark:border-white/5 dark:text-neutral-400"
    >
      <AlertCircleIcon className="h-4 w-4 flex-none text-amber-600 dark:text-amber-300" />
      <div className="min-w-0">
        {shown.map((notice, i) => (
          <span key={notice}>
            {i > 0 && <span aria-hidden> · </span>}
            <span>{notice}</span>
          </span>
        ))}
      </div>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className={cn(
            "ml-auto h-7 flex-none rounded-md border border-black/10 px-2.5 text-[11.5px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
            focusRing,
          )}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
