import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing, SelectionViewMode } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";

const btn = (active: boolean) =>
  cn(
    "px-2.5 h-6 rounded-md",
    focusRing,
    active
      ? "bg-white dark:bg-neutral-700 shadow-sm font-medium text-neutral-800 dark:text-neutral-100"
      : "text-neutral-500 dark:text-neutral-400",
  );

/** Range / Merged switch for a two-commit selection (issue #692): the
 * accumulated diff between the endpoints vs. the picked commits' net merged
 * diff. Both read the same selection — this only picks the semantics — so it
 * renders in whichever inspector is currently up. Never for three or more
 * commits (always merged, #881), nor for a selection that includes the WIP row
 * (that one is a working-tree range either way). */
export function SelectionViewToggle({ className }: { className?: string }) {
  const { t } = useTranslation("changes");
  const selectionView = useUi((s) => s.selectionView);
  const setSelectionView = useRepo((s) => s.setSelectionView);
  return (
    <div
      role="group"
      aria-label={t("rangeSelection.viewToggleAria")}
      className={cn(
        "flex shrink-0 rounded-lg bg-black/[0.06] p-0.5 text-[12px] dark:bg-white/[0.06]",
        className,
      )}
    >
      <button
        type="button"
        aria-pressed={selectionView === SelectionViewMode.Range}
        className={btn(selectionView === SelectionViewMode.Range)}
        onClick={() => setSelectionView(SelectionViewMode.Range)}
      >
        {t("rangeSelection.viewRange")}
      </button>
      <button
        type="button"
        aria-pressed={selectionView === SelectionViewMode.Merged}
        className={btn(selectionView === SelectionViewMode.Merged)}
        onClick={() => setSelectionView(SelectionViewMode.Merged)}
      >
        {t("rangeSelection.viewMerged")}
      </button>
    </div>
  );
}
