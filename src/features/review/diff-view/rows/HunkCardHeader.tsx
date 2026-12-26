// The `@@` strip above each hunk, shared by every diff view.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing, MONO_FONT } from "@/lib/ui";
import { CheckIcon } from "@/components/ui/icons";
import { countsLabel } from "@/features/review/diff-view/model/diffRows";

/** A hunk's stage/unstage affordance. `mode` flips label + icon; `disabledReason`
 * (e.g. truncated/untracked) shows a disabled pill with an explanatory title. */
export type HunkStage = {
  mode: "stage" | "unstage";
  onClick: () => void;
  onDiscard?: () => void;
  /** Shows discard disabled, with this title. */
  discardDisabledReason?: string | null;
  disabledReason?: string | null;
};

const PILL = cn(
  "flex h-7 flex-none items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-semibold",
  focusRing,
);

/** Flat full-width hunk header bar: the @@ header, the added/removed counts, and
 * (when staging is available) Discard and Stage/Unstage hunk pills. */
export const HunkCardHeader = ({
  header,
  add,
  del,
  stage,
  position,
}: {
  header: string;
  add: number;
  del: number;
  stage?: HunkStage | null;
  /** "Hunk 2 of 3" when difference navigation is on this hunk. Accent text only:
   * the default accent is the added-line green, so a tint would read as code. */
  position?: string | null;
}) => {
  const { t } = useTranslation("review");
  const disabled = !!stage?.disabledReason;
  return (
    <div className="flex h-9 items-center gap-2 border-b border-black/5 bg-black/[0.03] px-3 text-neutral-500 dark:border-white/5 dark:bg-white/[0.04] dark:text-neutral-400">
      {position && (
        <span className="flex-none text-[11.5px] font-semibold text-[color:var(--accent)]">{position}</span>
      )}
      <span className="min-w-0 truncate text-[12px]" style={{ fontFamily: MONO_FONT }}>
        {header}
      </span>
      <span
        className="flex-none rounded bg-black/[0.05] px-1.5 text-[11px] tabular-nums dark:bg-white/[0.06]"
        style={{ fontFamily: MONO_FONT }}
      >
        {countsLabel(add, del)}
      </span>
      {stage?.onDiscard && !disabled && (
        <button
          type="button"
          disabled={!!stage.discardDisabledReason}
          title={stage.discardDisabledReason ?? undefined}
          onClick={(e) => {
            e.stopPropagation();
            stage.onDiscard?.();
          }}
          className={cn(
            PILL,
            "ml-auto border-black/10 dark:border-white/10",
            stage.discardDisabledReason
              ? "cursor-not-allowed text-neutral-400 dark:text-neutral-500"
              : "text-neutral-600 hover:border-red-500/40 hover:text-red-600 dark:text-neutral-300 dark:hover:text-red-400",
          )}
        >
          {t("diff.discardHunk")}
        </button>
      )}
      {stage && (
        <button
          type="button"
          disabled={disabled}
          title={stage.disabledReason ?? undefined}
          onClick={(e) => {
            e.stopPropagation();
            stage.onClick();
          }}
          className={cn(
            PILL,
            (!stage.onDiscard || disabled) && "ml-auto",
            disabled
              ? "cursor-not-allowed border-black/10 text-neutral-400 dark:border-white/10"
              : stage.mode === "unstage"
                ? "border-[color:var(--accent)]/40 bg-[color:var(--accent)]/10 text-[color:var(--accent)]"
                : "border-black/10 text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
          )}
        >
          {!disabled && stage.mode === "unstage" && <CheckIcon width={10} height={10} />}
          {disabled
            ? t("diff.unavailable")
            : stage.mode === "unstage"
              ? t("diff.unstageHunk")
              : t("diff.stageHunk")}
        </button>
      )}
    </div>
  );
};
