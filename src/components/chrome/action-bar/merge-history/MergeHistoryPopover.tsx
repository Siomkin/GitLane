import { useTranslation } from "react-i18next";
import type { MergeHistoryStep } from "@/lib/api";
import { cn } from "@/lib/cn";
import { isMac } from "@/lib/platform";
import { formatKeys, keysFor, shortcutById, ShortcutId } from "@/lib/shortcuts";
import { focusRing } from "@/lib/ui";
import { useUi } from "@/store/ui";
import { PopoverContent } from "@/components/ui/popover";
import { ClockIcon, RedoIcon, UndoIcon } from "@/components/ui/icons";
import type { MergeHistoryView } from "./model";
import { MergeHistoryRow } from "./MergeHistoryRow";

export interface MergeHistoryPopoverProps {
  view: MergeHistoryView;
  busy: boolean;
  onBack: () => void;
  onForward: () => void;
  onSelectStep: (step: MergeHistoryStep, isActive: boolean) => void;
  onOpenRecovery: () => void;
  onClose: () => void;
}

/** Viewport-bounded disclosure popover opened by the unified Recover toolbar
 * button. The top Back/Forward bar and bottom "Open full Reflog recovery…"
 * action stay pinned (`flex-none`) so only the step list scrolls. */
export const MergeHistoryPopover = ({
  view,
  busy,
  onBack,
  onForward,
  onSelectStep,
  onOpenRecovery,
  onClose,
}: MergeHistoryPopoverProps) => {
  const { t } = useTranslation("chrome");
  const overrides = useUi((state) => state.shortcutOverrides);
  const backKeys = keysFor(shortcutById(ShortcutId.MergeBack), isMac, overrides);
  const forwardKeys = keysFor(shortcutById(ShortcutId.MergeForward), isMac, overrides);
  const backHint = backKeys ? formatKeys(backKeys, isMac) : null;
  const forwardHint = forwardKeys ? formatKeys(forwardKeys, isMac) : null;

  return (
    <PopoverContent
      data-merge-history-popover=""
      align="end"
      aria-label={t("mergeHistory.title")}
      positionerClassName="z-50"
      className="flex max-h-[min(520px,calc(100vh-116px))] w-[388px] flex-col overflow-hidden rounded-xl border border-black/10 bg-white shadow-[0_18px_44px_-8px_rgba(0,0,0,0.38)] dark:border-white/10 dark:bg-neutral-800"
    >
      {/* Pinned header */}
      <div className="flex flex-none items-center justify-between gap-2 border-b border-black/[0.06] px-3.5 py-2.5 dark:border-white/[0.07]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[13px] font-semibold text-neutral-900 dark:text-white">
            {t("mergeHistory.title")}
          </span>
          {view.branch && (
            <span className="truncate rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[color:var(--accent)]">
              {view.branch}
            </span>
          )}
        </div>
        {view.steps.length > 0 && (
          <span className="shrink-0 text-[11px] text-neutral-500 dark:text-neutral-400">
            {t("mergeHistory.stepCount", { count: view.steps.length })}
          </span>
        )}
      </div>

      {/* Pinned Back / Forward action bar */}
      <div className="grid flex-none grid-cols-2 gap-2 border-b border-black/[0.06] bg-black/[0.015] p-2 dark:border-white/[0.07] dark:bg-white/[0.015]">
        <button
          type="button"
          disabled={!view.canBack || busy}
          title={view.backTooltip}
          onClick={() => {
            onClose();
            onBack();
          }}
          className={cn(
            "flex h-8 items-center justify-between gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold transition-colors",
            focusRing,
            view.canBack && !busy
              ? "border-[color:var(--accent)]/35 bg-[var(--accent-soft)] text-[color:var(--accent)] hover:brightness-95 dark:hover:brightness-110"
              : "cursor-not-allowed border-black/10 bg-transparent text-neutral-400 opacity-50 dark:border-white/10 dark:text-neutral-500",
          )}
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <UndoIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t("mergeHistory.back")}</span>
          </span>
          {backHint && <span className="shrink-0 font-mono text-[10.5px] opacity-80">{backHint}</span>}
        </button>

        <button
          type="button"
          disabled={!view.canForward || busy}
          title={view.forwardTooltip}
          onClick={() => {
            onClose();
            onForward();
          }}
          className={cn(
            "flex h-8 items-center justify-between gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold transition-colors",
            focusRing,
            view.canForward && !busy
              ? "border-black/15 bg-black/[0.03] text-neutral-900 hover:bg-black/[0.06] dark:border-white/15 dark:bg-white/[0.05] dark:text-neutral-100 dark:hover:bg-white/[0.09]"
              : "cursor-not-allowed border-black/10 bg-transparent text-neutral-400 opacity-50 dark:border-white/10 dark:text-neutral-500",
          )}
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <RedoIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t("mergeHistory.forward")}</span>
          </span>
          {forwardHint && <span className="shrink-0 font-mono text-[10.5px] opacity-80">{forwardHint}</span>}
        </button>
      </div>

      {/* Scrollable step list */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
        {view.error && view.steps.length > 0 && (
          <div className="mb-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
            {t("mergeHistory.refreshFailed")}
          </div>
        )}
        {view.steps.length === 0 ? (
          <div className="px-3 py-5 text-center text-[12px] text-neutral-500 dark:text-neutral-400">
            {view.emptyMessage ?? t("mergeHistory.emptyGeneric")}
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {view.steps.map((row) => (
              <MergeHistoryRow
                key={row.key}
                row={row}
                highlighted={
                  (view.backStep !== null &&
                    row.step.afterOid === view.backStep.afterOid &&
                    row.step.beforeOid === view.backStep.beforeOid &&
                    row.step.timestamp === view.backStep.timestamp) ||
                  (view.forwardStep !== null &&
                    row.step.afterOid === view.forwardStep.afterOid &&
                    row.step.beforeOid === view.forwardStep.beforeOid &&
                    row.step.timestamp === view.forwardStep.timestamp)
                }
                disabled={busy}
                onSelect={(step, isActive) => {
                  onClose();
                  onSelectStep(step, isActive);
                }}
              />
            ))}
          </div>
        )}
        {view.truncated && (
          <div className="px-2.5 pb-1 pt-2 text-[11px] text-neutral-400">
            {t("mergeHistory.truncated")}
          </div>
        )}
      </div>

      {/* Pinned footer — always visible regardless of step list length */}
      <button
        type="button"
        onClick={() => {
          onClose();
          onOpenRecovery();
        }}
        className={cn(
          "flex flex-none items-center justify-between border-t border-black/[0.06] bg-black/[0.02] px-3.5 py-2.5 text-[12px] font-medium text-[color:var(--accent)] hover:bg-black/[0.04] dark:border-white/[0.07] dark:bg-white/[0.02] dark:hover:bg-white/[0.05]",
          focusRing,
        )}
      >
        <span className="inline-flex items-center gap-2">
          <ClockIcon className="h-3.5 w-3.5" />
          <span>{t("mergeHistory.openReflog")}</span>
        </span>
        <span aria-hidden>→</span>
      </button>
    </PopoverContent>
  );
};
