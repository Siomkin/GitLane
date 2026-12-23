import { useMemo, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { FileChange, WorkingChanges } from "@/lib/api";
import { fileWriteGuard, findGuardedFile } from "@/lib/advancedRepoState";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { ChevronRightIcon } from "@/components/ui/icons";
import { ChangedFileList, type FileListView } from "@/features/changes/file-list";

/** One Staging-area section of the Working Changes inspector (Unstaged or
 * Staged): header with its count and Stage/Unstage all, then the file list with
 * the hover stage/unstage action on every row and Tree-view folder. */
export function FileSection({
  title,
  files,
  totalCount,
  highlight,
  forceExpanded,
  collapsed = false,
  onToggleCollapsed,
  view,
  selectedPath,
  cursorPath,
  tone,
  allLabel,
  onAll,
  allDisabledReason,
  blockedReason,
  changes,
  onAction,
  onDirAction,
  onSelect,
  onContextMenu,
  onDirContextMenu,
  menuPath,
}: {
  title: string;
  files: FileChange[];
  /** Unfiltered section size — differs from `files.length` while filtering. */
  totalCount: number;
  highlight?: string;
  forceExpanded?: boolean;
  /** Whether the section body is collapsed by the user. Overridden while `forceExpanded` is true. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  view: FileListView;
  selectedPath: string | null;
  cursorPath?: string | null;
  tone: "stage" | "unstage";
  allLabel: string;
  onAll: () => void;
  allDisabledReason?: string | null;
  blockedReason?: string | null;
  changes: WorkingChanges;
  onAction: (path: string) => void;
  /** Stage/unstage every file under a Tree-view directory at once. */
  onDirAction: (paths: string[]) => void;
  onSelect: (path: string) => void;
  onContextMenu: (file: FileChange, e: MouseEvent) => void;
  /** Right-click on a Tree-view directory header (copy the folder's path). */
  onDirContextMenu: (dirPath: string, e: MouseEvent) => void;
  /** Path of the row whose context menu is open (highlighted), or null. */
  menuPath: string | null;
}) {
  const { t } = useTranslation("changes");
  // Block a folder roll-up when any file under it is guarded (advanced repo
  // state), mirroring the per-file guard the rows already apply. A path map
  // keeps this linear in the folder's size, not in the whole section's.
  const byPath = useMemo(() => new Map(files.map((f) => [f.path, f])), [files]);
  const dirBlocked = (paths: string[]) =>
    blockedReason ??
    fileWriteGuard(findGuardedFile(paths.flatMap((p) => byPath.get(p) ?? []), changes), changes);
  const filtered = files.length !== totalCount;
  const effectiveExpanded = Boolean(forceExpanded) || !collapsed;
  const countText = filtered ? `${files.length} / ${totalCount}` : String(totalCount);
  const toggleAria = forceExpanded
    ? `${title} (${countText})`
    : effectiveExpanded
      ? t("workingInspector.collapseSectionAria", { title, count: countText })
      : t("workingInspector.expandSectionAria", { title, count: countText });
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2 px-2">
        <button
          type="button"
          disabled={Boolean(forceExpanded)}
          aria-expanded={effectiveExpanded}
          aria-label={toggleAria}
          onClick={onToggleCollapsed}
          className={cn(
            "flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 text-left transition-colors",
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
        {/* Hidden while the filter narrows this section — "Stage all" acts on
            every file, including the hidden ones, so offering it then is a trap. */}
        {files.length > 0 && !filtered && (
          <button type="button"
            className={cn(
              "h-7 shrink-0 rounded-lg border border-black/10 px-3 text-[12px] font-medium text-neutral-700 hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/10 dark:text-neutral-200 dark:hover:bg-white/5",
              focusRing,
            )}
            onClick={allDisabledReason ? undefined : onAll}
            disabled={!!allDisabledReason}
            title={allDisabledReason ?? allLabel}
          >
            {allLabel}
          </button>
        )}
      </div>
      {effectiveExpanded && (
        files.length === 0 ? (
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
            onSelect={onSelect}
            onContextMenu={(path, e) => {
              const file = files.find((f) => f.path === path);
              if (file) onContextMenu(file, e);
            }}
            onDirContextMenu={onDirContextMenu}
            rowAction={(file) => ({
              tone,
              onAction: () => {
                if (!blockedReason) onAction(file.path);
              },
              disabledReason: blockedReason ?? fileWriteGuard(file, changes),
            })}
            dirAction={(paths) => ({
              tone,
              onAction: () => {
                if (!blockedReason) onDirAction(paths);
              },
              disabledReason: dirBlocked(paths),
            })}
            forceExpanded={forceExpanded}
            highlight={highlight}
          />
        )
      )}
    </div>
  );
}
