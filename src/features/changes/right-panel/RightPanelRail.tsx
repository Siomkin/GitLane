import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  CommitIcon,
  EditIcon,
  FolderIcon,
  PanelRightOpenIcon,
} from "@/components/ui/icons";
import type { FileChange } from "@/lib/api";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { selectWipGuarded } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { COMMIT_DIFF_ROUTE, commitDiffRouteFromRepo } from "@/store/selection";
import { useUi } from "@/store/ui";
import {
  countWorkingPaths,
  deriveRailIdentity,
  summarizeRailDiffStats,
} from "./rightPanelRailModel";
import { useRangeFiles } from "@/features/changes/range-selection/useRangeFiles";
import { useInspectorCommit } from "@/features/changes/commit-inspector/useInspectorCommit";

const EMPTY_FILES: FileChange[] = [];

const railButton = (active: boolean) =>
  cn(
    "relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors",
    focusRing,
    active
      ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
      : "text-neutral-500 hover:bg-black/[0.06] hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-white/[0.08] dark:hover:text-neutral-100",
  );

/** Collapsed 44px slim utility rail replacing `RightPanel` when folded. Keeps
 * high-signal working-tree count, active selection changed-file count, diff
 * stats, and one-click view jumps without reserving full inspector width. */
export function RightPanelRail() {
  const { t } = useTranslation("changes");
  const changes = useRepo((s) => s.changes);
  const commitFiles = useRepo((s) => s.commitFiles);
  const selectionDiff = useRepo((s) => s.selectionDiff);
  const wipSelected = useRepo((s) => s.wipSelected);
  const selectedCommit = useRepo((s) => s.selectedCommit);
  const selectedCommits = useRepo((s) => s.selectedCommits);
  const graph = useRepo((s) => s.graph);
  const rangeSwapped = useRepo((s) => s.rangeSwapped);
  const selectionView = useUi((s) => s.selectionView);
  const changesActive = useUi((s) => s.leftTab === "changes");
  const rightTab = useUi((s) => s.rightTab);
  const setRightTab = useUi((s) => s.setRightTab);
  const setRightPanelCollapsed = useUi((s) => s.setRightPanelCollapsed);

  const { selected, selectedStash } = useInspectorCommit();
  const route = commitDiffRouteFromRepo({
    wipSelected,
    selectedCommit,
    selectedCommits,
    selectionDiff,
    graph,
    selectionView,
    rangeSwapped,
  });

  const wipCount = useMemo(() => countWorkingPaths(changes), [changes]);
  const isRangeRoute = route.kind === COMMIT_DIFF_ROUTE.Range;
  const rangeFiles = useRangeFiles(
    isRangeRoute ? route.base : null,
    isRangeRoute ? route.head : null,
  );
  const isMergedSelectionRoute =
    route.kind === COMMIT_DIFF_ROUTE.Selection ||
    route.kind === COMMIT_DIFF_ROUTE.WorkingUnion;
  const activeFiles = isRangeRoute
    ? rangeFiles.files
    : isMergedSelectionRoute
      ? (selectionDiff?.files ?? EMPTY_FILES)
      : commitFiles;
  const detailsCount = activeFiles.length;
  const diffStats = useMemo(() => summarizeRailDiffStats(activeFiles), [activeFiles]);
  const identity = deriveRailIdentity({
    routeKind: route.kind,
    selectedShortId: selected?.shortId,
    stashIndex: selectedStash?.index,
    selectedCommitCount: selectedCommits.length,
  });

  const wipActive =
    rightTab === "details" && (changesActive || route.kind === COMMIT_DIFF_ROUTE.Working);
  const detailsActive = rightTab === "details" && !wipActive;
  const filesActive = rightTab === "files";

  const onExpand = () => setRightPanelCollapsed(false);
  const onJumpWip = () => {
    const revealWip = () => {
      setRightTab("details");
      setRightPanelCollapsed(false);
    };
    if (changesActive) {
      revealWip();
      return;
    }
    void selectWipGuarded(revealWip);
  };
  const onJumpDetails = () => {
    setRightTab("details");
    setRightPanelCollapsed(false);
  };
  const onJumpFiles = () => {
    setRightTab("files");
    setRightPanelCollapsed(false);
  };

  return (
    <aside
      aria-label={t("rightPanel.railAria")}
      className="flex min-h-0 min-w-0 flex-col items-center overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800"
    >
      <div className="flex h-12 w-full shrink-0 items-center justify-center border-b border-black/5 dark:border-white/5">
        <button
          type="button"
          onClick={onExpand}
          aria-label={t("rightPanel.expand")}
          title={t("rightPanel.expand")}
          className={cn(
            "flex h-8 w-8 items-center justify-center rounded-lg bg-black/[0.04] text-neutral-600 transition-colors hover:bg-black/[0.08] hover:text-neutral-900 dark:bg-white/[0.05] dark:text-neutral-300 dark:hover:bg-white/[0.1] dark:hover:text-neutral-100",
            focusRing,
          )}
        >
          <PanelRightOpenIcon className="h-4 w-4 shrink-0" />
        </button>
      </div>

      <div className="flex flex-col items-center gap-1.5 py-2">
        <button
          type="button"
          onClick={onJumpWip}
          aria-label={t("rightPanel.wipJump")}
          aria-pressed={wipActive}
          title={t("rightPanel.wipJump")}
          className={railButton(wipActive)}
        >
          <EditIcon className="h-4 w-4 shrink-0" />
          {wipCount > 0 && (
            <span className="absolute top-0 right-0 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-amber-600 px-1 text-[9.5px] font-bold leading-none text-white dark:bg-amber-500 dark:text-neutral-950">
              {wipCount > 99 ? "99+" : wipCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onJumpDetails}
          aria-label={t("rightPanel.detailsJump")}
          aria-pressed={detailsActive}
          title={t("rightPanel.detailsJump")}
          className={railButton(detailsActive)}
        >
          <CommitIcon className="h-4 w-4 shrink-0" />
          {detailsCount > 0 && (
            <span className="absolute top-0 right-0 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-neutral-500 px-1 text-[9.5px] font-bold leading-none text-white dark:bg-neutral-400 dark:text-neutral-950">
              {detailsCount > 99 ? "99+" : detailsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onJumpFiles}
          aria-label={t("rightPanel.filesJump")}
          aria-pressed={filesActive}
          title={t("rightPanel.filesJump")}
          className={railButton(filesActive)}
        >
          <FolderIcon className="h-4 w-4 shrink-0" />
        </button>
      </div>

      {(diffStats || identity) && (
        <div className="mt-auto flex flex-col items-center gap-0.5 pb-2.5 font-mono text-[10px] leading-tight">
          {diffStats && (
            <>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                +{diffStats.add}
                {diffStats.truncated ? "+" : ""}
              </span>
              <span className="font-semibold text-rose-600 dark:text-rose-400">
                -{diffStats.del}
              </span>
            </>
          )}
          {identity && (
            <span
              className={cn(
                "mt-0.5",
                identity.isStash
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-neutral-400 dark:text-neutral-500",
              )}
            >
              {identity.label}
            </span>
          )}
        </div>
      )}
    </aside>
  );
}
