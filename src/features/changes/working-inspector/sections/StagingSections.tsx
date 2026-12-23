import { useMemo, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { useCenterView } from "@/hooks/useCenterView";
import { stageAllGuardMessage, unstageAllGuardMessage } from "@/lib/advancedRepoState";
import {
  StagingGroupBy,
  StagingOrder,
  StagingSection,
  TrackedOrder,
} from "@/lib/ui";
import { activeWorkingFilePath, workingFileCursorPath } from "@/store/centerView";
import { fileViewHoldsDraft } from "@/store/fileViewState";
import { useRepo } from "@/store/repo";
import { useUi, fileMenuOf, FileMenuKind, MenuKind } from "@/store/ui";
import { includeRows } from "@/features/changes/working-inspector/model/includeList";
import { TrackedFileSection } from "./TrackedFileSection";
import { filterFilesByName } from "@/features/changes/file-list";
import { sortForView, splitTrackedUntracked } from "@/features/changes/working-inspector/model/workingChangesModel";
import { FileSection } from "./WorkingFileSection";
import { ChangeSource, type WorkingChangeSource } from "@/store/repoTypes";

/** Owns both Staging-area grouping branches (`Staged & Unstaged` and
 * partition-first `Tracked & Untracked`), memoized filtering/sorting, section
 * ordering, stable section keys (preserving Tree folder collapse state across
 * reorders), selection/menu wiring, and persisted collapse bindings. */
export function StagingSections({
  query,
  filtering,
  onSelectFile,
  onDirContextMenu,
}: {
  query: string;
  filtering: boolean;
  onSelectFile: (path: string, source: WorkingChangeSource) => void;
  onDirContextMenu: (dirPath: string, e: MouseEvent) => void;
}) {
  const { t } = useTranslation("changes");
  const changes = useRepo((state) => state.changes);
  const selectedFile = useRepo((state) => state.selectedFile);
  const stageFile = useRepo((state) => state.stageFile);
  const unstageFile = useRepo((state) => state.unstageFile);
  const stagePaths = useRepo((state) => state.stagePaths);
  const unstagePaths = useRepo((state) => state.unstagePaths);
  const stageAll = useRepo((state) => state.stageAll);
  const unstageAll = useRepo((state) => state.unstageAll);
  const operationActive = useRepo((state) => state.operation !== null);
  const inlineDraftBlocked = useRepo(
    (state) => state.fileView?.surface === "diff" && fileViewHoldsDraft(state.fileView),
  );
  const view = useUi((state) => state.fileListView);
  const sort = useUi((state) => state.fileListSort);
  const groupBy = useUi((state) => state.stagingGroupBy);
  const stagingOrder = useUi((state) => state.stagingOrder);
  const trackedOrder = useUi((state) => state.trackedOrder);
  const collapsed = useUi((state) => state.collapsedStagingSections);
  const toggleSection = useUi((state) => state.toggleStagingSection);
  const openUiMenu = useUi((state) => state.openMenu);
  const fileMenu = useUi(fileMenuOf);
  const centerView = useCenterView();

  const inlineDraftReason = inlineDraftBlocked ? t("repoFiles.unsavedChanges") : null;
  const openWorkingMenu = (path: string, staged: boolean, e: MouseEvent) => {
    e.preventDefault();
    openUiMenu({
      kind: MenuKind.File,
      state: { kind: FileMenuKind.Working, x: e.clientX, y: e.clientY, path, discard: { staged } },
    });
  };

  // Memoize filtering and sorting against data/query/view/sort dependencies so
  // selection changes, context menus, and section collapses never re-sort.
  const trackedData = useMemo(() => {
    if (groupBy !== StagingGroupBy.TrackedUntracked) return null;
    const { tracked, untracked } = splitTrackedUntracked(includeRows(changes));
    return {
      tracked: sortForView(filterFilesByName(tracked, query), view, sort),
      untracked: sortForView(filterFilesByName(untracked, query), view, sort),
      trackedTotal: tracked.length,
      untrackedTotal: untracked.length,
    };
  }, [changes, query, view, sort, groupBy]);

  const stagedUnstagedData = useMemo(() => {
    if (groupBy === StagingGroupBy.TrackedUntracked) return null;
    return {
      unstaged: sortForView(filterFilesByName(changes.unstaged, query), view, sort),
      staged: sortForView(filterFilesByName(changes.staged, query), view, sort),
    };
  }, [changes.unstaged, changes.staged, query, view, sort, groupBy]);

  if (trackedData) {
    const activePath = activeWorkingFilePath(centerView, selectedFile);
    const cursorPath = workingFileCursorPath(centerView, selectedFile);
    const menuPath = fileMenu?.kind === FileMenuKind.Working ? fileMenu.path : null;

    const trackedNode = (
      <TrackedFileSection
        key={StagingSection.Tracked}
        title={t("workingInspector.tracked")}
        rows={trackedData.tracked}
        totalCount={trackedData.trackedTotal}
        changes={changes}
        view={view}
        query={query}
        collapsed={Boolean(collapsed[StagingSection.Tracked])}
        forceExpanded={filtering}
        onToggleCollapsed={() => toggleSection(StagingSection.Tracked)}
        selectedPath={activePath}
        cursorPath={cursorPath}
        menuPath={menuPath}
        onSelect={onSelectFile}
        onContextMenu={openWorkingMenu}
        onDirContextMenu={onDirContextMenu}
      />
    );
    const untrackedNode = (
      <TrackedFileSection
        key={StagingSection.Untracked}
        title={t("workingInspector.untracked")}
        rows={trackedData.untracked}
        totalCount={trackedData.untrackedTotal}
        changes={changes}
        view={view}
        query={query}
        collapsed={Boolean(collapsed[StagingSection.Untracked])}
        forceExpanded={filtering}
        onToggleCollapsed={() => toggleSection(StagingSection.Untracked)}
        selectedPath={activePath}
        cursorPath={cursorPath}
        menuPath={menuPath}
        onSelect={onSelectFile}
        onContextMenu={openWorkingMenu}
        onDirContextMenu={onDirContextMenu}
      />
    );
    return trackedOrder === TrackedOrder.UntrackedFirst
      ? [untrackedNode, trackedNode]
      : [trackedNode, untrackedNode];
  }

  const stageAllBlocked =
    inlineDraftReason ?? stageAllGuardMessage(changes);
  const unstageAllBlocked =
    inlineDraftReason ?? unstageAllGuardMessage(changes, operationActive);
  const menuPathFor = (staged: boolean) =>
    fileMenu?.kind === FileMenuKind.Working && fileMenu.discard.staged === staged
      ? fileMenu.path
      : null;

  const unstagedNode = (
    <FileSection
      key={StagingSection.Unstaged}
      title={t("workingInspector.unstaged")}
      files={stagedUnstagedData!.unstaged}
      totalCount={changes.unstaged.length}
      highlight={query}
      forceExpanded={filtering}
      collapsed={Boolean(collapsed[StagingSection.Unstaged])}
      onToggleCollapsed={() => toggleSection(StagingSection.Unstaged)}
      view={view}
      selectedPath={activeWorkingFilePath(centerView, selectedFile, ChangeSource.Unstaged)}
      cursorPath={workingFileCursorPath(centerView, selectedFile, ChangeSource.Unstaged)}
      tone="stage"
      allLabel={t("workingInspector.stageAll")}
      onAll={stageAll}
      allDisabledReason={stageAllBlocked}
      blockedReason={inlineDraftReason}
      changes={changes}
      onAction={stageFile}
      onDirAction={stagePaths}
      onSelect={(p) => onSelectFile(p, ChangeSource.Unstaged)}
      onContextMenu={(f, e) => openWorkingMenu(f.path, false, e)}
      onDirContextMenu={onDirContextMenu}
      menuPath={menuPathFor(false)}
    />
  );
  const stagedNode = (
    <FileSection
      key={StagingSection.Staged}
      title={t("workingInspector.staged")}
      files={stagedUnstagedData!.staged}
      totalCount={changes.staged.length}
      highlight={query}
      forceExpanded={filtering}
      collapsed={Boolean(collapsed[StagingSection.Staged])}
      onToggleCollapsed={() => toggleSection(StagingSection.Staged)}
      view={view}
      selectedPath={activeWorkingFilePath(centerView, selectedFile, ChangeSource.Staged)}
      cursorPath={workingFileCursorPath(centerView, selectedFile, ChangeSource.Staged)}
      tone="unstage"
      allLabel={t("workingInspector.unstageAll")}
      onAll={unstageAll}
      allDisabledReason={unstageAllBlocked}
      blockedReason={inlineDraftReason}
      changes={changes}
      onAction={unstageFile}
      onDirAction={unstagePaths}
      onSelect={(p) => onSelectFile(p, ChangeSource.Staged)}
      onContextMenu={(f, e) => openWorkingMenu(f.path, true, e)}
      onDirContextMenu={onDirContextMenu}
      menuPath={menuPathFor(true)}
    />
  );
  return stagingOrder === StagingOrder.StagedFirst
    ? [stagedNode, unstagedNode]
    : [unstagedNode, stagedNode];
}
