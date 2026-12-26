import { useMemo, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { WorkingChanges } from "@/lib/api";
import { FileListSort, FileListView } from "@/lib/ui";
import { TriStateCheckbox } from "@/components/ui/TriStateCheckbox";
import { ChangedFileList, filterFilesByName } from "@/features/changes/file-list";
import { includeRows, withHeadCounts } from "@/features/review/working-rows/includeList";
import { useIncludeActions } from "@/features/changes/working-inspector/model/useIncludeActions";
import { sortForView } from "@/features/changes/working-inspector/model/workingChangesModel";
import type { WorkingChangeSource } from "@/store/repo/types";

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
  onSelect: (path: string, source: WorkingChangeSource) => void;
  onContextMenu: (path: string, staged: boolean, e: MouseEvent) => void;
  onDirContextMenu: (dirPath: string, e: MouseEvent) => void;
}) {
  const { t } = useTranslation("changes");
  const rows = useMemo(() => withHeadCounts(includeRows(changes)), [changes]);
  const displayRows = useMemo(() => {
    const filteredRows = filterFilesByName(rows, query ?? "");
    return sortForView(filteredRows, view, sort);
  }, [rows, query, view, sort]);
  const filtered = displayRows.length !== rows.length;
  const actions = useIncludeActions(displayRows, changes);

  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2 px-2">
        {rows.length > 0 && !filtered && (
          <TriStateCheckbox
            checked={actions.sectionRollup}
            label={actions.sectionRollup === true ? t("fileList.excludeAll") : t("fileList.includeAll")}
            onChange={actions.toggleAll}
            disabledReason={actions.sectionDisabledReason}
          />
        )}
        <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {t("fileList.changesHeading")} ({filtered ? `${displayRows.length} / ${rows.length}` : rows.length})
        </span>
      </div>
      {actions.files.length === 0 ? (
        <div className="px-2 py-1 text-[13px] text-neutral-400">
          {rows.length > 0 ? t("fileList.noFilterMatch") : t("fileList.noFiles")}
        </div>
      ) : (
        <ChangedFileList
          files={actions.files}
          view={view}
          compact={false}
          activePath={selectedPath}
          cursorPath={cursorPath}
          menuActivePath={menuPath}
          onSelect={(path) => onSelect(path, actions.sourceFor(path))}
          onContextMenu={(path, e) => onContextMenu(path, actions.isStagedOnly(path), e)}
          onDirContextMenu={onDirContextMenu}
          rowAction={actions.rowAction}
          dirAction={actions.dirAction}
          forceExpanded={forceExpanded}
          highlight={query}
        />
      )}
    </div>
  );
}
