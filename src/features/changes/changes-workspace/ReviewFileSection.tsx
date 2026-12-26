// One file's section in the multi-file changes review: sticky header (expand
// toggle, status, counts, stage/unstage checkbox) plus the lazily-loaded diff
// body. Presentational — all state and dispatch come in as props (GL-174).

import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { FileChange, FileDiff, WorkingChanges } from "@/lib/api";
import { fileWriteGuard } from "@/lib/advancedRepoState";
import { cn } from "@/lib/cn";
import { basename, dirname } from "@/lib/paths";
import { FileIcon } from "@/components/ui/FileIcon";
import { StatusPill } from "@/components/ui/StatusBadge";
import { ChangeCounts } from "@/components/ui/ChangeCounts";
import { UnifiedDiffBody } from "@/features/review/diff-view/DiffBody";
import { BinaryDiff } from "@/features/review/diff-view/BinaryDiff";
import { emptyDiffNotice } from "@/features/review/diff-view/model/diffRows";
import { TriStateCheckbox } from "@/components/ui/TriStateCheckbox";
import { workSurface } from "@/features/review/working-rows/changesReviewModel";
import type { IncludeState } from "@/features/review/working-rows/includeList";
import { ChangeSource } from "@/store/repo/types";

export function ReviewFileSection({
  file,
  source,
  checked,
  expanded,
  loading,
  diff,
  changes,
  menuActive = false,
  onHeader,
  onToggle,
  onContextMenu,
}: {
  file: FileChange;
  source: ChangeSource;
  /** Staged, partly staged, or not. */
  checked: IncludeState;
  expanded: boolean;
  loading: boolean;
  diff: FileDiff | null;
  changes: WorkingChanges;
  /** Highlight the sticky header while its shared file context menu is open. */
  menuActive?: boolean;
  onHeader: () => void;
  onToggle: () => void;
  onContextMenu?: (e: MouseEvent) => void;
}) {
  const { t } = useTranslation("changes");
  const staged = source === ChangeSource.Staged;
  const disabledReason = fileWriteGuard(file, changes);
  return (
    <section className="border-b border-black/5 dark:border-white/5">
      {/* role="button" div (not a real <button>) so the stage/unstage control
          below can be a real nested <button> without invalid button-in-button
          nesting — the same pattern as WorktreeRow / CommitRow. */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        aria-label={
          expanded
            ? t("changesWorkspace.collapsePath", { path: file.path })
            : t("changesWorkspace.expandPath", { path: file.path })
        }
        className={cn(
          "flex items-center gap-2 px-4 h-11 w-full cursor-pointer text-left bg-white/95 dark:bg-neutral-800/95 border-b border-black/5 dark:border-white/5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]",
          // A collapsed section is only its header, so there is nothing to stick
          // over, and a blurred layer per file makes long lists scroll badly.
          expanded && "sticky top-0 z-10 backdrop-blur",
          menuActive && "ring-2 ring-inset ring-[var(--accent)]",
        )}
        onClick={onHeader}
        onContextMenu={onContextMenu}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onHeader();
          }
        }}
      >
        <span className="w-3 flex-none text-[10px] text-neutral-400">{expanded ? "▾" : "▸"}</span>
        <span className="text-[color:var(--accent)]">
          <FileIcon path={file.path} size={20} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px]">
          <span className="text-neutral-400">{dirname(file.path)}</span>
          <strong className="font-semibold text-neutral-800 dark:text-neutral-100">{basename(file.path)}</strong>
        </span>
        <StatusPill status={file.status} />
        <ChangeCounts
          add={file.add}
          del={file.del}
          binary={file.binary}
          addAtLeast={file.lineCountTruncated}
          className="text-[11px]"
        />
        {file.advanced && (
          <span className="rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-300">
            {file.advanced.message}
          </span>
        )}
        {/* Keeps Enter/Space on the checkbox from also toggling the row's expansion. */}
        <span className="flex" onKeyDown={(e) => e.stopPropagation()}>
          <TriStateCheckbox
            checked={checked}
            label={
              staged
                ? t("changesWorkspace.unstagePath", { path: file.path })
                : t("changesWorkspace.stagePath", { path: file.path })
            }
            onChange={onToggle}
            disabledReason={disabledReason}
          />
        </span>
      </div>
      {expanded && (
        <div className="bg-white dark:bg-neutral-800">
          {loading ? (
            <div className="px-4 py-3 text-xs text-neutral-400">{t("changesWorkspace.loadingDiff")}</div>
          ) : diff && diff.binary ? (
            <BinaryDiff diff={diff} contextSource={source} />
          ) : diff && !diff.binary && diff.hunks.length > 0 ? (
            <UnifiedDiffBody hunks={diff.hunks} file={file.path} surface={workSurface(source)} />
          ) : (
            <div className="px-4 py-3 text-xs text-neutral-400">
              {diff === null
                ? t("changesWorkspace.loadDiffError")
                : diff
                  ? emptyDiffNotice(diff.status, diff.whitespaceOnly)
                  : t("changesWorkspace.noVisibleDiff")}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
