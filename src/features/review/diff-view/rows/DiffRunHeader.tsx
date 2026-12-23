import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { MONO_FONT } from "@/lib/ui";
import { countsLabel, type RunHeaderRow } from "@/features/review/diff-view/model/diffRows";

/** The label above one run of changed lines in `Full file` mode, where the `@@`
 * headers are hidden. `current` marks the run difference navigation is on. Not
 * selectable: it sits between code lines and must stay out of copied code. */
export function DiffRunHeader({ run, current }: { run: RunHeaderRow; current: boolean }) {
  const { t } = useTranslation("review");
  return (
    <div className="flex h-6 select-none items-center gap-2 border-y border-black/5 bg-black/[0.03] px-3 text-[11px] text-neutral-500 dark:border-white/5 dark:bg-white/[0.04] dark:text-neutral-400">
      <span
        className={cn("font-semibold", current ? "text-[color:var(--accent)]" : "text-neutral-600 dark:text-neutral-300")}
      >
        {t("diff.changePosition", { current: run.runIndex + 1, total: run.totalRuns })}
      </span>
      <span className="tabular-nums" style={{ fontFamily: MONO_FONT }}>
        {countsLabel(run.add, run.del)}
      </span>
    </div>
  );
}
