import { useMemo, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { FileChange, WorkingChanges } from "@/lib/api";
import { fileWriteGuard, findGuardedFile } from "@/lib/advancedRepoState";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { fileViewHoldsDraft } from "@/store/fileViewState";
import { ChevronRightIcon } from "@/components/ui/icons";
import { TriStateCheckbox } from "@/components/ui/TriStateCheckbox";
import { ChangedFileList, type FileListView } from "./file-list";
import {
  includeRowsByPath,
  includeTarget,
  rollupState,
  rowFiles,
  type IncludeRow,
} from "./includeList";

/** One collapsible section (`Tracked` or `Untracked`) in Staging-area view's
 * `Tracked & Untracked` grouping. Reuses `includeList.ts` tri-state row, folder,
 * and section checkboxes while checking write guards on both sides of `changes`
 * and blocking mutations while an inline diff draft is dirty. */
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
  onSelect: (path: string, source: "unstaged" | "staged") => void;
  onContextMenu: (path: string, staged: boolean, e: MouseEvent) => void;
  onDirContextMenu: (dirPath: string, e: MouseEvent) => void;
}) {
  const { t } = useTranslation("changes");
  const blocked = useRepo(
    (state) => state.fileView?.surface === "diff" && fileViewHoldsDraft(state.fileView),
  );
  const stagePaths = useRepo((state) => state.stagePaths);
  const unstagePaths = useRepo((state) => state.unstagePaths);
  const byPath = useMemo(() => includeRowsByPath(rows), [rows]);
  // Both sides of a partly staged file count toward its guard.
  const changesByPath = useMemo(() => {
    const map = new Map<string, FileChange[]>();
    for (const f of [...changes.unstaged, ...changes.staged]) {
      map.set(f.path, [...(map.get(f.path) ?? []), f]);
    }
    return map;
  }, [changes]);
  const files = useMemo(() => rowFiles(rows), [rows]);
  const allPaths = useMemo(() => rows.map((r) => r.path), [rows]);
  const filtered = rows.length !== totalCount;
  const effectiveExpanded = Boolean(forceExpanded) || !collapsed;
  const countText = filtered ? `${rows.length} / ${totalCount}` : String(totalCount);

  const toggle = (paths: string[]) => {
    if (blocked) return;
    const target = includeTarget(byPath, paths);
    if (target.paths.length === 0) return;
    void (target.action === "stage" ? stagePaths : unstagePaths)(target.paths);
  };
  const guardFor = (paths: string[]) =>
    blocked
      ? t("repoFiles.unsavedChanges")
      : fileWriteGuard(
          findGuardedFile(
            paths.flatMap((p) => changesByPath.get(p) ?? []),
            changes,
          ),
          changes,
        );

  const toggleAria = forceExpanded
    ? `${title} (${countText})`
    : effectiveExpanded
      ? t("workingInspector.collapseSectionAria", { title, count: countText })
      : t("workingInspector.expandSectionAria", { title, count: countText });
  const sectionRollup = rollupState(byPath, allPaths);

  return (
    <div>
      <div className="group mb-1.5 flex items-center gap-1.5 px-2">
        {rows.length > 0 && !filtered && (
          <TriStateCheckbox
            checked={sectionRollup}
            label={sectionRollup === true ? t("fileList.excludeAll") : t("fileList.includeAll")}
            onChange={() => toggle(allPaths)}
            disabledReason={guardFor(allPaths)}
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
        (files.length === 0 ? (
          <div className="px-2 py-1 text-[13px] text-neutral-400">
            {totalCount > 0 ? t("fileList.noFilterMatch") : t("fileList.noFiles")}
          </div>
        ) : (
          <ChangedFileList
            files={files}
            view={view}
            compact={false}
            activePath={selectedPath}
            cursorPath={cursorPath}
            menuActivePath={menuPath}
            onSelect={(path) =>
              onSelect(path, byPath.get(path)?.source === "staged" ? "staged" : "unstaged")
            }
            onContextMenu={(path, e) =>
              onContextMenu(path, byPath.get(path)?.source === "staged", e)
            }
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
        ))}
    </div>
  );
}
