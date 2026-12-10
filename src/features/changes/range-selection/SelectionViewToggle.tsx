import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { useRepo } from "@/store/repo";

const btn = (active: boolean) =>
  cn(
    "px-2.5 h-6 rounded-md",
    active
      ? "bg-white dark:bg-neutral-700 shadow-sm font-medium text-neutral-800 dark:text-neutral-100"
      : "text-neutral-500 dark:text-neutral-400",
  );

/** Range / Merged switch for a multi-commit selection (issue #692): the
 * accumulated diff between the endpoints vs. the picked commits' net merged
 * diff. Both read the same selection — this only picks the semantics — so it
 * renders in whichever inspector is currently up, and never for a selection
 * that includes the WIP row (that one is a working-tree range either way). */
export function SelectionViewToggle({ className }: { className?: string }) {
  const { t } = useTranslation("changes");
  const selectionView = useRepo((s) => s.selectionView);
  const setSelectionView = useRepo((s) => s.setSelectionView);
  return (
    <div
      role="group"
      aria-label={t("rangeSelection.viewToggleAria")}
      className={cn(
        "flex rounded-lg bg-black/[0.06] p-0.5 text-[12px] dark:bg-white/[0.06]",
        className,
      )}
    >
      <button
        type="button"
        aria-pressed={selectionView === "range"}
        className={btn(selectionView === "range")}
        onClick={() => setSelectionView("range")}
      >
        {t("rangeSelection.viewRange")}
      </button>
      <button
        type="button"
        aria-pressed={selectionView === "merged"}
        className={btn(selectionView === "merged")}
        onClick={() => setSelectionView("merged")}
      >
        {t("rangeSelection.viewMerged")}
      </button>
    </div>
  );
}
