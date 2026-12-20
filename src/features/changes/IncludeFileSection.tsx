import { useMemo, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { FileChange, WorkingChanges } from "@/lib/api";
import { fileWriteGuard, findGuardedFile } from "@/lib/advancedRepoState";
import { FileListSort } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { fileViewHoldsDraft } from "@/store/fileViewState";
import { TriStateCheckbox } from "@/components/ui/TriStateCheckbox";
import { ChangedFileList, filterFilesByName, FileListView } from "./file-list";
import { includeRows, includeRowsByPath, includeTarget, rollupState, rowFiles } from "./includeList";
import { sortChangedFiles } from "./workingChangesModel";

/** The Include view's single list: every changed path once, with a three-state
 * checkbox that stages or unstages the whole file (or folder). Uses the folder
 * actions even for one file so ticking a row never moves the open diff. */
export function IncludeFileSection({
  changes,
  query,
  forceExpanded,
  view,
  sort = FileListSort.Path,
  selectedPath,
  cursorPath,
  menuPath,
  onSelect,
  onContextMenu,
  onDirContextMenu,
}: {
  changes: WorkingChanges;
  query?: string;
  forceExpanded?: boolean;
  view: FileListView;
  sort?: FileListSort;
  selectedPath: string | null;
  cursorPath?: string | null;
  /** Path of the row whose context menu is open, or null. */
  menuPath: string | null;
  onSelect: (path: string, source: "unstaged" | "staged") => void;
  onContextMenu: (path: string, staged: boolean, e: MouseEvent) => void;
  onDirContextMenu: (dirPath: string, e: MouseEvent) => void;
}) {
  const { t } = useTranslation("changes");
  const blocked = useRepo((state) => state.fileView?.surface === "diff" && fileViewHoldsDraft(state.fileView));
  const stagePaths = useRepo((state) => state.stagePaths);
  const unstagePaths = useRepo((state) => state.unstagePaths);
  const rows = useMemo(() => includeRows(changes), [changes]);
  const byPath = useMemo(() => includeRowsByPath(rows), [rows]);
  // Both sides of a partly staged file count toward its guard.
  const changesByPath = useMemo(() => {
    const map = new Map<string, FileChange[]>();
    for (const f of [...changes.unstaged, ...changes.staged]) {
      map.set(f.path, [...(map.get(f.path) ?? []), f]);
    }
    return map;
  }, [changes]);
  const filteredFiles = filterFilesByName(rowFiles(rows), query ?? "");
  const files = view === FileListView.Path ? sortChangedFiles(filteredFiles, sort) : filteredFiles;
  const filtered = files.length !== rows.length;

  const toggle = (paths: string[]) => {
    if (blocked) return;
    const target = includeTarget(byPath, paths);
    if (target.paths.length === 0) return;
    void (target.action === "stage" ? stagePaths : unstagePaths)(target.paths);
  };
  const guardFor = (paths: string[]) =>
    blocked ? t("repoFiles.unsavedChanges") : fileWriteGuard(
      findGuardedFile(paths.flatMap((p) => changesByPath.get(p) ?? []), changes),
      changes,
    );
  const allPaths = rows.map((r) => r.path);

  return (
    <div>
      <div className="group mb-1.5 flex items-center gap-2 px-2">
        {rows.length > 0 && !filtered && (
          <TriStateCheckbox
            checked={rollupState(byPath, allPaths)}
            label={rollupState(byPath, allPaths) === true ? t("fileList.excludeAll") : t("fileList.includeAll")}
            onChange={() => toggle(allPaths)}
            disabledReason={guardFor(allPaths)}
          />
        )}
        <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {t("fileList.changesHeading")} ({filtered ? `${files.length} / ${rows.length}` : rows.length})
        </span>
      </div>
      {files.length === 0 ? (
        <div className="px-2 py-1 text-[13px] text-neutral-400">
          {rows.length > 0 ? t("fileList.noFilterMatch") : t("fileList.noFiles")}
        </div>
      ) : (
        <ChangedFileList
          files={files}
          view={view}
          compact={false}
          activePath={selectedPath}
          cursorPath={cursorPath}
          menuActivePath={menuPath}
          onSelect={(path) => onSelect(path, byPath.get(path)?.source === "staged" ? "staged" : "unstaged")}
          onContextMenu={(path, e) => onContextMenu(path, byPath.get(path)?.source === "staged", e)}
          onDirContextMenu={onDirContextMenu}
          rowAction={(file) => {
            const checked = byPath.get(file.path)?.checked ?? false;
            return {
              tone: checked === true ? "unstage" : "stage",
              checked,
              onAction: () => toggle([file.path]),
              disabledReason: guardFor([file.path]),
            };
          }}
          dirAction={(paths) => {
            const checked = rollupState(byPath, paths);
            return {
              tone: checked === true ? "unstage" : "stage",
              checked,
              onAction: () => toggle(paths),
              disabledReason: guardFor(paths),
            };
          }}
          forceExpanded={forceExpanded}
          highlight={query}
        />
      )}
    </div>
  );
}
