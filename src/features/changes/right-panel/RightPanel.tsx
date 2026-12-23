import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { useRepo } from "@/store/repo";
import { COMMIT_DIFF_ROUTE, commitDiffRouteFromRepo } from "@/store/selection";
import { useUi } from "@/store/ui";
import { FilesPanel } from "@/features/repo-files";
import { CommitCheckoutBar } from "@/features/changes/commit-inspector/CommitCheckoutBar";
import { CommitInspector } from "@/features/changes/commit-inspector/CommitInspector";
import { MergedSelectionInspector } from "@/features/changes/merged-selection";
import { RangeSelectionInspector } from "@/features/changes/range-selection";
import { WorkingInspector } from "@/features/changes/working-inspector/WorkingInspector";

const tabBtn = (active: boolean) =>
  cn(
    "px-2.5 h-6 rounded-md text-[12px]",
    active
      ? "bg-white dark:bg-neutral-700 shadow-sm font-medium text-neutral-800 dark:text-neutral-100"
      : "text-neutral-500 dark:text-neutral-400",
  );

/** Right-hand panel. A single header line (same height as the left graph
 * toolbar) carries the selected commit's identity + Checkout on the left and the
 * Details/Files toggle on the right. Below it the Details tab is the contextual
 * inspector (working changes, a multi-commit merged diff, or the selected
 * commit) and the Files tab browses the selected commit's full tree or the
 * repository's worktree. */
export const RightPanel = () => {
  const { t } = useTranslation("changes");
  const wipSelected = useRepo((state) => state.wipSelected);
  const selectedCommit = useRepo((state) => state.selectedCommit);
  const selectedCommits = useRepo((state) => state.selectedCommits);
  const selectionDiff = useRepo((state) => state.selectionDiff);
  const graph = useRepo((state) => state.graph);
  const rangeSwapped = useRepo((state) => state.rangeSwapped);
  const selectionView = useUi((state) => state.selectionView);
  // Commits picked together with the WIP row: one merged diff that ends at the
  // working tree, so the merged inspector owns it rather than the working one.
  // Keyed on the derived route — `wipSelected` alone is not the mode bit, since
  // a refresh republishes the graph tip into `selectedCommits` even for a plain
  // WIP selection, which must stay on the working inspector.
  const route = commitDiffRouteFromRepo({
    wipSelected,
    selectedCommit,
    selectedCommits,
    selectionDiff,
    graph,
    selectionView,
    rangeSwapped,
  });
  const changesActive = useUi((state) => state.leftTab === "changes");
  const openChangesView = useUi((state) => state.openChangesView);
  const rightTab = useUi((state) => state.rightTab);
  const setRightTab = useUi((state) => state.setRightTab);
  // The commit identity/Checkout bar belongs to the commit-details case only —
  // not the working-changes, multi-select, or Files views.
  const showCommitBar =
    rightTab === "details" && !changesActive && route.kind === COMMIT_DIFF_ROUTE.Commit;
  return (
    <aside className="@container flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800">
      <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-black/5 px-2.5 dark:border-white/5">
        <div className="flex min-w-0 flex-1 items-center">{showCommitBar && <CommitCheckoutBar />}</div>
        <div
          role="group"
          aria-label={t("rightPanel.viewAria")}
          className="flex shrink-0 rounded-lg bg-black/[0.06] p-0.5 dark:bg-white/[0.06]"
        >
          <button
            type="button"
            aria-pressed={rightTab === "details"}
            className={tabBtn(rightTab === "details")}
            onClick={() => setRightTab("details")}
          >
            {t("rightPanel.details")}
          </button>
          <button
            type="button"
            aria-pressed={rightTab === "files"}
            className={tabBtn(rightTab === "files")}
            onClick={() => setRightTab("files")}
          >
            {t("rightPanel.files")}
          </button>
        </div>
      </div>
      {rightTab === "files" ? (
        <FilesPanel />
      ) : changesActive ? (
        <WorkingInspector onOpenChanges={openChangesView} />
      ) : route.kind === COMMIT_DIFF_ROUTE.Range ? (
        <RangeSelectionInspector base={route.base} head={route.head} />
      ) : route.kind === COMMIT_DIFF_ROUTE.WorkingUnion ||
        route.kind === COMMIT_DIFF_ROUTE.Selection ? (
        <MergedSelectionInspector />
      ) : route.kind === COMMIT_DIFF_ROUTE.Working ? (
        <WorkingInspector onOpenChanges={openChangesView} />
      ) : (
        <CommitInspector />
      )}
    </aside>
  );
};
