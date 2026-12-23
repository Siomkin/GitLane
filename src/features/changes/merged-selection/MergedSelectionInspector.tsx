import { type MouseEvent, useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { FileChange } from "@/lib/api";
import { useCenterView } from "@/hooks/useCenterView";
import { summarizeFiles } from "@/lib/changeSummary";
import { activeCommittedFilePath } from "@/store/centerView";
import { openCompareGuarded, toggleCommitFileGuarded } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { rangeEndpoints } from "@/store/selection";
import { useUi, FileMenuKind, MenuKind } from "@/store/ui";
import { ChangeTypeCounts } from "@/features/changes/ChangeTypeCounts";
import { canRestoreCommittedFile } from "@/features/changes/file-menu/committedFileMenu";
import { ChangedFileList } from "@/features/changes/file-list";
import { WorkingDisplayPopover } from "@/features/changes/file-list/WorkingDisplayPopover";
import { sortForView } from "@/features/changes/working-inspector/model/workingChangesModel";
import { SelectionViewToggle } from "@/features/changes/range-selection";
import { SelectionCommitList } from "./SelectionCommitList";
import { mergedCommitRows, selectionCountLabel, workingUnionReview, workingUnionSpan } from "./mergedSelection";
import { ChangeSource } from "@/store/repoTypes";

const EMPTY_FILES: FileChange[] = [];

/** Inspector shown when more than one commit is selected, or when commits are
 * selected together with the uncommitted WIP row (GL-68/GL-69): the merged
 * ("union") diff across the whole selection — the selected-commit list plus the
 * net change per file across every selected commit. Works for any selection
 * (contiguous or not); the backend `selection_diff` composes it. With the WIP
 * row in the pick the range instead ends at the working tree (`workingBase`). */
export function MergedSelectionInspector() {
  const { t } = useTranslation("changes");
  const graph = useRepo((s) => s.graph);
  const selectedCommits = useRepo((s) => s.selectedCommits);
  const selectionDiff = useRepo((s) => s.selectionDiff);
  const selectedFile = useRepo((s) => s.selectedFile);
  const openSelectionReview = useUi((s) => s.openSelectionReview);
  const openMenu = useUi((s) => s.openMenu);
  const commitPathIsRestorable = useRepo((s) => s.commitPathIsRestorable);
  const view = useUi((s) => s.fileListView);
  const setView = useUi((s) => s.setFileListView);
  const sort = useUi((s) => s.fileListSort);
  const setSort = useUi((s) => s.setFileListSort);

  const count = selectedCommits.length;
  // Set when the WIP row is part of the selection: the merged diff runs from
  // this base to the working tree, uncommitted changes included.
  const workingBase = selectionDiff?.workingBase ?? null;
  // A range can't skip rows: commits sitting between the oldest and newest pick
  // are in the diff too, so report the real span instead of just the pick count.
  const spanned = workingBase ? workingUnionSpan({ graph, selectionDiff, selectedCommits }) : count;
  const selectionIds = selectionDiff?.commits ?? selectedCommits;
  const rows = mergedCommitRows(graph, selectionIds);
  // Only show the Range toggle when the selection can actually resolve to a
  // range (commits+WIP is a range already, and trimmed/missing picks can't).
  const canRange = useMemo(
    () => !workingBase && rangeEndpoints(graph, selectionIds) !== null,
    [workingBase, graph, selectionIds],
  );
  const files = selectionDiff?.files ?? EMPTY_FILES;
  const displayFiles = useMemo(() => sortForView(files, view, sort), [files, view, sort]);
  const loading = selectionDiff?.loading ?? false;
  const error = selectionDiff?.error ?? null;
  const centerView = useCenterView();
  const activePath = activeCommittedFilePath(centerView, selectedFile);
  const cursorPath = selectedFile?.source === ChangeSource.Commit ? selectedFile.path : null;

  const reviewAll = () => {
    // A working-tree-ended selection has no commit union to stack — the compare
    // surface already reviews base..working tree, so hand it over there.
    if (workingBase) {
      void openCompareGuarded(workingUnionReview({ graph, selectionDiff, selectedCommits }, workingBase));
      return;
    }
    const label = t("mergedSelection.reviewTitle", { count: files.length, commits: count });
    openSelectionReview(selectionDiff?.commits ?? selectedCommits, label);
  };
  // Committed files (ADR 0003): Restore from the newest selected commit still
  // in the loaded graph (selection tip). Multi-commit unions have no per-file
  // owning commit in the list, so this is intentional — not a range restore.
  const restoreOid = rows[0]?.id;
  const onContextMenu = async (path: string, e: MouseEvent) => {
    e.preventDefault();
    // Read coordinates before the await — React reuses the synthetic event.
    const { clientX: x, clientY: y } = e;
    const file = files.find((entry) => entry.path === path);
    // The union list can surface a path the selection tip doesn't own (a
    // non-contiguous selection where a newer, unselected commit deleted it), so
    // probe the tip per file and only offer Restore when the blob is really
    // there — rather than offering it and erroring on click.
    const canRestore =
      !!restoreOid &&
      canRestoreCommittedFile(file, restoreOid) &&
      (await commitPathIsRestorable(restoreOid, path).catch(() => false));
    openMenu({ kind: MenuKind.File, state: {
      kind: FileMenuKind.Committed,
      x,
      y,
      path,
      ...(canRestore && restoreOid ? { restore: { commitOid: restoreOid } } : {}),
    } });
  };
  const onDirContextMenu = (dirPath: string, e: MouseEvent) => {
    e.preventDefault();
    openMenu({ kind: MenuKind.File, state: { kind: FileMenuKind.Directory, x: e.clientX, y: e.clientY, path: dirPath, working: false } });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto pb-5 pt-2">
      <div className="px-2">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          <h1 className="text-[16px] font-semibold text-neutral-800 dark:text-neutral-100">
            {selectionCountLabel(count, !!workingBase)}
          </h1>
          {/* Issue #692: the range view is one click away — unless the pick ends
              at the working tree (already a range) or endpoints can't resolve. */}
          {canRange && <SelectionViewToggle />}
        </div>
        <p className="mt-1 text-xs text-neutral-400">
          {workingBase
            ? spanned > count
              ? t("mergedSelection.viewingSinceExtra", {
                  base: workingBase.slice(0, 7),
                  count: spanned,
                  extra: spanned - count,
                })
              : t("mergedSelection.viewingSince", {
                  base: workingBase.slice(0, 7),
                  count: spanned,
                })
            : t("mergedSelection.viewingMerged", { count })}
          {/* The list can only show commits in the loaded graph window; note any
              selected commit that isn't, so the count never silently disagrees. */}
          {rows.length < count ? t("mergedSelection.notShown", { count: count - rows.length }) : ""}
        </p>
      </div>

      <div className="px-2">
        <SelectionCommitList rows={rows} />
      </div>

      <div className="mx-2 h-px bg-black/5 dark:bg-white/5" />

      <div className="flex items-center justify-between px-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {t("commitInspector.changedFiles")}
          {files.length > 0 ? ` (${files.length})` : ""}
        </span>
        {files.length > 0 && (
          <button type="button"
            className="text-xs font-medium text-[color:var(--accent)] hover:underline"
            onClick={reviewAll}
          >
            {t("commitInspector.reviewAll")}
          </button>
        )}
      </div>

      {files.length > 0 && (
        <div className="flex items-center justify-between px-2">
          <ChangeTypeCounts summary={summarizeFiles(files)} />
          <WorkingDisplayPopover
            view={view}
            sort={sort}
            onViewChange={setView}
            onSortChange={setSort}
          />
        </div>
      )}

      {error ? (
        <p className="px-2 text-[13px] text-rose-500">{error}</p>
      ) : loading ? (
        <p className="px-2 text-[13px] text-neutral-400">{t("mergedSelection.loading")}</p>
      ) : files.length === 0 ? (
        <p className="px-2 text-[13px] text-neutral-400">{t("mergedSelection.empty")}</p>
      ) : (
        <ChangedFileList
          files={displayFiles}
          view={view}
          activePath={activePath}
          cursorPath={cursorPath}
          onSelect={(path) => void toggleCommitFileGuarded(path)}
          onContextMenu={onContextMenu}
          onDirContextMenu={onDirContextMenu}
        />
      )}
    </div>
  );
}
