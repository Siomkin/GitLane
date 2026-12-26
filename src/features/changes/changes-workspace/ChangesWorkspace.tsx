// The multi-file staging review container (GL-174 folder module): store
// selectors, toolbar layout, and per-row dispatch. Row derivation and the
// per-snapshot diff cache live in useWorkingTreeDiffs; the row rendering in
// ReviewFileSection; the pure policies in review/working-rows.

import { useRef, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { advancedNotices, fileWriteGuard, stageAllGuardMessage, unstageAllGuardMessage } from "@/lib/advancedRepoState";
import { summarizeChanges } from "@/lib/changeSummary";
import { cn } from "@/lib/cn";
import { control } from "@/lib/ui";
import { useElementWidth } from "@/hooks/useElementWidth";
import { useWorkspaceEscape } from "@/hooks/useWorkspaceEscape";
import { selectFileGuarded as selectFile } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { useUi, fileMenuOf, FileMenuKind, MenuKind } from "@/store/ui";
import { BackToGraphButton } from "@/components/ui/BackToGraphButton";
import { ToolbarOverflow } from "@/components/ui/ToolbarOverflow";
import { AdvancedRepoBanner } from "@/features/advanced-repo/AdvancedRepoBanner";
import { HandToAgentBar } from "@/features/review/comments/HandToAgentBar";
import { DiffWhitespaceSelect } from "@/features/review/header/controls/DiffWhitespaceSelect";
import { ChangeTypeCounts } from "@/features/review/ChangeTypeCounts";
import { WORK_SURFACES } from "@/features/review/working-rows/changesReviewModel";
import { ReviewFileSection } from "./ReviewFileSection";
import { useWorkingTreeDiffs } from "./useWorkingTreeDiffs";
import { ChangeSummaryCard } from "./ChangeSummaryCard";
import { ChangeSource } from "@/store/repo/types";

/** Width thresholds (px) for progressively compacting the Changes workspace header. */
const CHANGES_HEADER_BREAKPOINTS = {
  hideHint: 960,
  compactToolbar: 760,
  hideCounts: 480,
} as const;

export function ChangesWorkspace({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation(["changes", "review"]);
  const headerRef = useRef<HTMLDivElement>(null);
  const headerWidth = useElementWidth(headerRef);
  const showHint = headerWidth === 0 || headerWidth >= CHANGES_HEADER_BREAKPOINTS.hideHint;
  const showCounts = headerWidth === 0 || headerWidth >= CHANGES_HEADER_BREAKPOINTS.hideCounts;
  const compactToolbar = headerWidth > 0 && headerWidth < CHANGES_HEADER_BREAKPOINTS.compactToolbar;
  const changes = useRepo((state) => state.changes);
  const repoPath = useRepo((state) => state.summary?.path ?? null);
  const stageFile = useRepo((state) => state.stageFile);
  const unstageFile = useRepo((state) => state.unstageFile);
  const stageAll = useRepo((state) => state.stageAll);
  const unstageAll = useRepo((state) => state.unstageAll);
  const operationActive = useRepo((state) => state.operation !== null);
  const openUiMenu = useUi((s) => s.openMenu);
  const fileMenu = useUi(fileMenuOf);
  const notices = advancedNotices(changes);
  const stageAllBlocked = stageAllGuardMessage(changes);
  const unstageAllBlocked = unstageAllGuardMessage(changes, operationActive);

  const { rows, total, open, setOpen, diffs } = useWorkingTreeDiffs(changes, repoPath);

  // Esc backs out the same way the header's Graph button does (issue #687).
  useWorkspaceEscape(onBack);

  // Same shared ADR 0002 menu as WorkingInspector (GL-337): discard bucket
  // matches the row's staged/unstaged source so Ignore/Discard labels stay right.
  const openMenu = (path: string, staged: boolean, e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    openUiMenu({ kind: MenuKind.File, state: { kind: FileMenuKind.Working, x: e.clientX, y: e.clientY, path, discard: { staged } } });
  };
  const menuPathFor = (staged: boolean) =>
    fileMenu?.kind === FileMenuKind.Working && fileMenu.discard.staged === staged
      ? fileMenu.path
      : null;

  const stageActions = (stacked: boolean) => (
    <>
      <button
        type="button"
        className={cn(
          control,
          "h-8 min-h-0 shrink-0 whitespace-nowrap px-3 text-xs",
          stacked && "flex-1",
        )}
        onClick={stageAllBlocked ? undefined : stageAll}
        disabled={changes.unstaged.length === 0 || !!stageAllBlocked}
        title={stageAllBlocked ?? undefined}
      >
        {t("workingInspector.stageAll")}
      </button>
      <button
        type="button"
        className={cn(
          control,
          "h-8 min-h-0 shrink-0 whitespace-nowrap px-3 text-xs",
          stacked && "flex-1",
        )}
        onClick={unstageAllBlocked ? undefined : unstageAll}
        disabled={changes.staged.length === 0 || !!unstageAllBlocked}
        title={unstageAllBlocked ?? undefined}
      >
        {t("workingInspector.unstageAll")}
      </button>
    </>
  );

  return (
    <main className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-black/5 dark:border-white/5 bg-white dark:bg-neutral-800 shadow-sm">
      <div
        ref={headerRef}
        className="relative flex h-12 flex-none items-center gap-3 border-b border-black/5 px-4 dark:border-white/5"
      >
        <span className="min-w-0 truncate text-[14px] font-semibold text-neutral-800 dark:text-neutral-100">
          {t("changesWorkspace.reviewing", { count: total })}
        </span>
        {showCounts && <ChangeTypeCounts summary={summarizeChanges(changes)} className="flex-none" />}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {compactToolbar ? (
            <ToolbarOverflow
              label={t("review:header.moreActions")}
              size="md"
              className="space-y-2.5"
            >
              <DiffWhitespaceSelect size="sm" wrapperClassName="w-full" className="w-full" />
              <div className="flex gap-2">{stageActions(true)}</div>
            </ToolbarOverflow>
          ) : (
            <>
              {showHint && (
                <span className="whitespace-nowrap text-xs text-neutral-400">
                  {t("changesWorkspace.tickToStage")}
                </span>
              )}
              <DiffWhitespaceSelect size="md" />
              {stageActions(false)}
            </>
          )}
        </div>
        <BackToGraphButton
          label={t("changesWorkspace.graph")}
          title={t("changesWorkspace.graphTitle")}
          compact={compactToolbar}
          size="md"
          onClick={onBack}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-white dark:bg-neutral-800">
        <AdvancedRepoBanner notices={notices} />
        {total > 0 && <ChangeSummaryCard />}
        {total === 0 ? (
          <div className="grid h-full place-content-center text-sm text-neutral-400">
            {t("changesWorkspace.noLocalChanges")}
          </div>
        ) : (
          rows.map(({ path, file, source, key, checked }) => {
            const expanded = !!open[path];
            const staged = source === ChangeSource.Staged;
            return (
              <ReviewFileSection
                key={path}
                file={file}
                source={source}
                checked={checked}
                expanded={expanded}
                loading={expanded && diffs[key] === undefined}
                diff={expanded ? diffs[key] ?? null : null}
                changes={changes}
                menuActive={menuPathFor(staged) === path}
                onHeader={() => {
                  const willOpen = !expanded;
                  setOpen((o) => ({ ...o, [path]: willOpen }));
                  // Focus this file in the right panel; its diff loads locally.
                  if (willOpen) void selectFile(path, source);
                }}
                onToggle={() => {
                  if (fileWriteGuard(file, changes)) return;
                  if (source === ChangeSource.Staged) {
                    unstageFile(path);
                  } else {
                    stageFile(path);
                    // Approving a file collapses it in place (it keeps its slot).
                    setOpen((o) => ({ ...o, [path]: false }));
                  }
                }}
                onContextMenu={(e) => openMenu(path, staged, e)}
              />
            );
          })
        )}
      </div>

      <HandToAgentBar surfaces={WORK_SURFACES} />
    </main>
  );
}
