import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { WorkingChanges } from "@/lib/api";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { ChevronRightIcon } from "@/components/ui/icons";
import { TriStateCheckbox } from "@/components/ui/TriStateCheckbox";
import { ChangedFileList, type FileListView } from "@/features/changes/file-list";
import type { IncludeRow } from "@/features/changes/working-inspector/model/includeList";
import { useIncludeActions } from "@/features/changes/working-inspector/model/useIncludeActions";
import type { WorkingChangeSource } from "@/store/repoTypes";

/** One collapsible section (`Tracked` or `Untracked`) in Staging-area view's
 * `Tracked & Untracked` grouping. Reuses `useIncludeActions` for tri-state row,
 * folder, and section checkboxes, dual-side write guards, and dirty-draft
 * blocking while keeping its own collapsible header and count/empty UI. */
export function TrackedFileSection({
  title,
  rows,
  totalCount,
  changes,
  view,
  query,
  collapsed,
  forceExpanded,
  onToggleCollapsed,
  selectedPath,
  cursorPath,
  menuPath,
  onSelect,
  onContextMenu,
  onDirContextMenu,
}: {
  title: string;
  /** Filtered (and optionally sorted) rows belonging to this section. */
  rows: IncludeRow[];
  /** Unfiltered section size — differs from `rows.length` while filtering. */
  totalCount: number;
  changes: WorkingChanges;
  view: FileListView;
  query?: string;
  collapsed: boolean;
  forceExpanded?: boolean;
  onToggleCollapsed: () => void;
  selectedPath: string | null;
  cursorPath?: string | null;
  /** Path of the row whose context menu is open (bucket-agnostic), or null. */
  menuPath: string | null;
  onSelect: (path: string, source: WorkingChangeSource) => void;
  onContextMenu: (path: string, staged: boolean, e: MouseEvent) => void;
  onDirContextMenu: (dirPath: string, e: MouseEvent) => void;
}) {
  const { t } = useTranslation("changes");
  const actions = useIncludeActions(rows, changes);
  const filtered = rows.length !== totalCount;
  const effectiveExpanded = Boolean(forceExpanded) || !collapsed;
  const countText = filtered ? `${rows.length} / ${totalCount}` : String(totalCount);

  const toggleAria = forceExpanded
    ? `${title} (${countText})`
    : effectiveExpanded
      ? t("workingInspector.collapseSectionAria", { title, count: countText })
      : t("workingInspector.expandSectionAria", { title, count: countText });

  return (
    <div>
      <div className="group mb-1.5 flex items-center gap-1.5 px-2">
        {rows.length > 0 && !filtered && (
          <TriStateCheckbox
            checked={actions.sectionRollup}
            label={actions.sectionRollup === true ? t("fileList.excludeAll") : t("fileList.includeAll")}
            onChange={actions.toggleAll}
            disabledReason={actions.sectionDisabledReason}
          />
        )}
        <button
          type="button"
          disabled={Boolean(forceExpanded)}
          aria-expanded={effectiveExpanded}
          aria-label={toggleAria}
          onClick={onToggleCollapsed}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-0.5 text-left transition-colors",
            forceExpanded
              ? "cursor-default"
              : "cursor-pointer hover:bg-black/5 dark:hover:bg-white/5",
            focusRing,
          )}
        >
          <ChevronRightIcon
            className={cn(
              "h-3 w-3 shrink-0 text-neutral-400 transition-transform",
              effectiveExpanded && "rotate-90",
            )}
          />
          <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            {title} ({countText})
          </span>
        </button>
      </div>
      {effectiveExpanded &&
        (actions.files.length === 0 ? (
          <div className="px-2 py-1 text-[13px] text-neutral-400">
            {totalCount > 0 ? t("fileList.noFilterMatch") : t("fileList.noFiles")}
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
        ))}
    </div>
  );
}
