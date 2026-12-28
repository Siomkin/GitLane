import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { FileChange } from "@/lib/api";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { basename, dirname } from "@/lib/paths";
import { FileIcon } from "@/components/ui/FileIcon";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ChangeCounts } from "@/components/ui/ChangeCounts";
import { HighlightMatch } from "@/components/ui/HighlightMatch";
import { TriStateCheckbox } from "@/components/ui/TriStateCheckbox";
import { CHECKBOX_INSET, movedFrom, pathRowHeight, type FileRowAction } from "./types";

/** The shared file row: working changes (with a stage/unstage action) and
 * commit changed-file lists (no action).
 *
 * The stage/unstage control is a sibling `<button type="button">` overlaying the row — not
 * nested inside the row button (which would be invalid HTML and produce a
 * double tab stop). It's hidden and `pointer-events-none` at rest so clicks at
 * the right edge still select the row, and reveals on row hover or its own
 * keyboard focus. */
export function FileRow({
  file,
  active,
  onClick,
  onContextMenu,
  menuActive = false,
  action,
  compact = false,
  highlight,
}: {
  file: FileChange;
  active: boolean;
  onClick: () => void;
  /** Right-click handler (working-changes rows open a context menu). */
  onContextMenu?: (e: MouseEvent) => void;
  /** This row is the open context menu's target — ringed so it's clear which
   * file the menu acts on while focus sits in the floating menu. */
  menuActive?: boolean;
  action?: FileRowAction;
  compact?: boolean;
  /** Active filter query — its first occurrence is marked in the name/dir. */
  highlight?: string;
}) {
  const { t } = useTranslation(["changes", "review"]);
  const oldPath = movedFrom(file);
  const actionLabel = action?.tone === "stage" ? t("fileList.stageFileAria") : t("fileList.unstageFileAria");
  const actionDisabled = !!action?.disabledReason;
  // An include checkbox is always visible at the leading edge; the classic
  // stage/unstage action is a hover overlay at the trailing edge.
  const checkbox = action?.checked !== undefined ? action : undefined;
  const hoverAction = checkbox ? undefined : action;

  return (
    <div className="group relative select-none" onContextMenu={onContextMenu}>
      <button
        type="button"
        data-path={file.path}
        aria-current={active || undefined}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-none px-2 text-left hover:bg-black/5 dark:hover:bg-white/5",
          focusRing,
          active && "bg-[var(--accent-soft)]",
          menuActive && "bg-[var(--accent-soft)] ring-1 ring-inset ring-[color:var(--accent)]",
        )}
        style={{
          height: pathRowHeight(file),
          ...(checkbox && { paddingLeft: 8 + CHECKBOX_INSET }),
        }}
        onClick={onClick}
      >
        <FileIcon path={file.path} size={compact ? 16 : 20} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] leading-[17px] text-neutral-800 dark:text-neutral-100">
            <HighlightMatch text={basename(file.path)} query={highlight ?? ""} />
          </span>
          {/* Always show the directory — in compact rows too (a selected commit's
              file list), so the location is clear, matching the working-changes
              rows. */}
          <span className="block truncate text-[11px] leading-[14px] text-neutral-400">{dirname(file.path)}</span>
          {oldPath && (
            <span title={oldPath} className="block truncate text-[11px] leading-[14px] text-neutral-400">
              {t("review:fileHistory.renamedFrom", { path: oldPath })}
            </span>
          )}
          {file.advanced && (
            <span className="mt-0.5 block truncate text-[10.5px] font-medium text-amber-600 dark:text-amber-400">
              {file.advanced.message}
            </span>
          )}
        </span>
        <span
          className={cn(
            "flex shrink-0 items-center gap-2 text-xs transition-opacity",
            hoverAction && "group-hover:opacity-0",
          )}
        >
          <ChangeCounts
            add={file.add}
            del={file.del}
            binary={file.binary}
            addAtLeast={file.lineCountTruncated}
          />
          <StatusBadge status={file.status} />
        </span>
      </button>
      {checkbox && (
        <TriStateCheckbox
          checked={checkbox.checked!}
          label={
            checkbox.checked === true
              ? t("fileList.excludePath", { path: file.path })
              : t("fileList.includePath", { path: file.path })
          }
          onChange={checkbox.onAction}
          disabledReason={checkbox.disabledReason}
          className="absolute left-2 top-1/2 -translate-y-1/2"
        />
      )}
      {hoverAction && (
        <button
          type="button"
          aria-label={actionLabel}
          title={hoverAction.disabledReason ?? actionLabel}
          onClick={actionDisabled ? undefined : hoverAction.onAction}
          disabled={actionDisabled}
          className={cn(
            "absolute right-2 top-1/2 h-8 -translate-y-1/2 rounded-lg px-3 text-[12px] font-medium leading-8",
            "opacity-0 transition-opacity pointer-events-none",
            actionDisabled
              ? "group-hover:pointer-events-auto group-hover:opacity-55 focus-visible:pointer-events-auto focus-visible:opacity-55 disabled:cursor-not-allowed"
              : "group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100",
            focusRing,
            hoverAction.tone === "stage"
              ? "bg-[var(--accent)] text-white hover:brightness-110"
              : "border border-black/10 bg-white text-neutral-700 hover:bg-black/5 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-white/10",
          )}
        >
          {hoverAction.tone === "stage" ? t("fileList.stageFileButton") : t("fileList.unstageButton")}
        </button>
      )}
    </div>
  );
}
