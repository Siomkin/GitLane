import { useMemo, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { FileChange, WorkingChanges } from "@/lib/api";
import {
  FileListSort,
  FileListView,
  StagingGroupBy,
  StagingOrder,
  StagingSection,
  TrackedOrder,
} from "@/lib/ui";
import { useUi } from "@/store/ui";
import { includeRows } from "./includeList";
import { TrackedFileSection } from "./TrackedFileSection";
import { filterFilesByName } from "./file-list";
import { sortChangedFiles, splitTrackedUntracked } from "./workingChangesModel";
import { FileSection } from "./WorkingFileSection";

/** Owns both Staging-area grouping branches (`Staged & Unstaged` and
 * partition-first `Tracked & Untracked`), section ordering, stable section keys
 * (preserving Tree folder collapse state across reorders), and persisted
 * collapse bindings. */
export function StagingSections({
  changes,
  view,
  sort,
  query,
  filtering,
  inlineDraftReason,
  stageAllBlocked,
  unstageAllBlocked,
  singleRowActivePath,
  singleRowCursorPath,
  singleRowMenuPath,
  unstagedActivePath,
  unstagedCursorPath,
  stagedActivePath,
  stagedCursorPath,
  unstagedMenuPath,
  stagedMenuPath,
  onStageFile,
  onUnstageFile,
  onStagePaths,
  onUnstagePaths,
  onStageAll,
  onUnstageAll,
  onSelectFile,
  onFileMenu,
  onIncludeFileMenu,
  onDirContextMenu,
}: {
  changes: WorkingChanges;
  view: FileListView;
  sort: FileListSort;
  query: string;
  filtering: boolean;
  inlineDraftReason: string | null;
  stageAllBlocked: string | null;
  unstageAllBlocked: string | null;
  singleRowActivePath: string | null;
  singleRowCursorPath: string | null;
  singleRowMenuPath: string | null;
  unstagedActivePath: string | null;
  unstagedCursorPath: string | null;
  stagedActivePath: string | null;
  stagedCursorPath: string | null;
  unstagedMenuPath: string | null;
  stagedMenuPath: string | null;
  onStageFile: (path: string) => void;
  onUnstageFile: (path: string) => void;
  onStagePaths: (paths: string[]) => void;
  onUnstagePaths: (paths: string[]) => void;
  onStageAll: () => void;
  onUnstageAll: () => void;
  onSelectFile: (path: string, source: "unstaged" | "staged") => void;
  onFileMenu: (file: FileChange, staged: boolean, e: MouseEvent) => void;
  onIncludeFileMenu: (path: string, staged: boolean, e: MouseEvent) => void;
  onDirContextMenu: (dirPath: string, e: MouseEvent) => void;
}) {
  const { t } = useTranslation("changes");
  const groupBy = useUi((state) => state.stagingGroupBy);
  const stagingOrder = useUi((state) => state.stagingOrder);
  const trackedOrder = useUi((state) => state.trackedOrder);
  const collapsed = useUi((state) => state.collapsedStagingSections);
  const toggleSection = useUi((state) => state.toggleStagingSection);
  const isList = view === FileListView.Path;

  const { trackedAll, untrackedAll } = useMemo(() => {
    if (groupBy !== StagingGroupBy.TrackedUntracked) {
      return { trackedAll: [], untrackedAll: [] };
    }
    const split = splitTrackedUntracked(includeRows(changes));
    return { trackedAll: split.tracked, untrackedAll: split.untracked };
  }, [changes, groupBy]);

  if (groupBy === StagingGroupBy.TrackedUntracked) {
    const fTracked = filterFilesByName(trackedAll, query);
    const fUntracked = filterFilesByName(untrackedAll, query);
    const sTracked = isList ? sortChangedFiles(fTracked, sort) : fTracked;
    const sUntracked = isList ? sortChangedFiles(fUntracked, sort) : fUntracked;

    const trackedNode = (
      <TrackedFileSection
        key={StagingSection.Tracked}
        title={t("workingInspector.tracked")}
        rows={sTracked}
        totalCount={trackedAll.length}
        changes={changes}
        view={view}
        query={query}
        collapsed={Boolean(collapsed[StagingSection.Tracked])}
        forceExpanded={filtering}
        onToggleCollapsed={() => toggleSection(StagingSection.Tracked)}
        selectedPath={singleRowActivePath}
        cursorPath={singleRowCursorPath}
        menuPath={singleRowMenuPath}
        onSelect={onSelectFile}
        onContextMenu={onIncludeFileMenu}
        onDirContextMenu={onDirContextMenu}
      />
    );
    const untrackedNode = (
      <TrackedFileSection
        key={StagingSection.Untracked}
        title={t("workingInspector.untracked")}
        rows={sUntracked}
        totalCount={untrackedAll.length}
        changes={changes}
        view={view}
        query={query}
        collapsed={Boolean(collapsed[StagingSection.Untracked])}
        forceExpanded={filtering}
        onToggleCollapsed={() => toggleSection(StagingSection.Untracked)}
        selectedPath={singleRowActivePath}
        cursorPath={singleRowCursorPath}
        menuPath={singleRowMenuPath}
        onSelect={onSelectFile}
        onContextMenu={onIncludeFileMenu}
        onDirContextMenu={onDirContextMenu}
      />
    );
    return trackedOrder === TrackedOrder.UntrackedFirst
      ? [untrackedNode, trackedNode]
      : [trackedNode, untrackedNode];
  }

  const fUnstaged = filterFilesByName(changes.unstaged, query);
  const fStaged = filterFilesByName(changes.staged, query);
  const sUnstaged = isList ? sortChangedFiles(fUnstaged, sort) : fUnstaged;
  const sStaged = isList ? sortChangedFiles(fStaged, sort) : fStaged;

  const unstagedNode = (
    <FileSection
      key={StagingSection.Unstaged}
      title={t("workingInspector.unstaged")}
      files={sUnstaged}
      totalCount={changes.unstaged.length}
      highlight={query}
      forceExpanded={filtering}
      collapsed={Boolean(collapsed[StagingSection.Unstaged])}
      onToggleCollapsed={() => toggleSection(StagingSection.Unstaged)}
      view={view}
      selectedPath={unstagedActivePath}
      cursorPath={unstagedCursorPath}
      tone="stage"
      allLabel={t("workingInspector.stageAll")}
      onAll={onStageAll}
      allDisabledReason={stageAllBlocked}
      blockedReason={inlineDraftReason}
      changes={changes}
      onAction={onStageFile}
      onDirAction={onStagePaths}
      onSelect={(p) => onSelectFile(p, "unstaged")}
      onContextMenu={(f, e) => onFileMenu(f, false, e)}
      onDirContextMenu={onDirContextMenu}
      menuPath={unstagedMenuPath}
    />
  );
  const stagedNode = (
    <FileSection
      key={StagingSection.Staged}
      title={t("workingInspector.staged")}
      files={sStaged}
      totalCount={changes.staged.length}
      highlight={query}
      forceExpanded={filtering}
      collapsed={Boolean(collapsed[StagingSection.Staged])}
      onToggleCollapsed={() => toggleSection(StagingSection.Staged)}
      view={view}
      selectedPath={stagedActivePath}
      cursorPath={stagedCursorPath}
      tone="unstage"
      allLabel={t("workingInspector.unstageAll")}
      onAll={onUnstageAll}
      allDisabledReason={unstageAllBlocked}
      blockedReason={inlineDraftReason}
      changes={changes}
      onAction={onUnstageFile}
      onDirAction={onUnstagePaths}
      onSelect={(p) => onSelectFile(p, "staged")}
      onContextMenu={(f, e) => onFileMenu(f, true, e)}
      onDirContextMenu={onDirContextMenu}
      menuPath={stagedMenuPath}
    />
  );
  return stagingOrder === StagingOrder.StagedFirst
    ? [stagedNode, unstagedNode]
    : [unstagedNode, stagedNode];
}
