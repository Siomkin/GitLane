import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { FileIcon } from "@/components/ui/FileIcon";
import { CheckIcon, CloseIcon, EditIcon } from "@/components/ui/icons";
import { InlineSpinner } from "@/components/ui/Loading";
import { useElementWidth } from "@/hooks/useElementWidth";
import { cn } from "@/lib/cn";
import { formatNumber } from "@/lib/i18n/format";
import { isMac } from "@/lib/platform";
import { ShortcutId, formatShortcut } from "@/lib/shortcuts";
import { formatBytes } from "@/lib/binaryFile";
import { focusRing } from "@/lib/ui";
import { FileViewMode } from "./mode";

const segBtn = (active: boolean) =>
  cn(
    "h-6 shrink-0 whitespace-nowrap rounded-md px-2.5",
    focusRing,
    active
      ? "bg-white font-medium text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
      : "text-neutral-500 dark:text-neutral-400",
  );

/** Source / Preview segmented switcher — matches the changed-files
 * `FileViewToggle` idiom. Rendered only for files that have a rendered form. */
function ModeToggle({ mode, onMode }: { mode: FileViewMode; onMode: (m: FileViewMode) => void }) {
  const { t } = useTranslation("changes");
  return (
    <div
      role="group"
      aria-label={t("repoFiles.modeGroupAria")}
      className="flex shrink-0 rounded-lg bg-black/[0.06] p-0.5 text-[12px] dark:bg-white/[0.06]"
    >
      <button
        type="button"
        aria-pressed={mode === FileViewMode.Source}
        className={segBtn(mode === FileViewMode.Source)}
        onClick={() => onMode(FileViewMode.Source)}
      >
        {t("repoFiles.modeSource")}
      </button>
      <button
        type="button"
        aria-pressed={mode === FileViewMode.Preview}
        className={segBtn(mode === FileViewMode.Preview)}
        onClick={() => onMode(FileViewMode.Preview)}
      >
        {t("repoFiles.modePreview")}
      </button>
    </div>
  );
}

export interface FileViewHeaderProps {
  path: string;
  /** Total line count (for the read stats), or null when binary/unavailable. */
  totalLines: number | null;
  /** Byte size for the stats line, or null to hide it. */
  size: number | null;
  /** Short commit id shown as a passive context badge when the content comes
   * from a commit's tree rather than the worktree (issue #714), else null. */
  commitContext?: string | null;
  showPreview: boolean;
  mode: FileViewMode;
  onMode: (m: FileViewMode) => void;
  editable: boolean;
  /** Why a readable file still can't be edited (shown on a disabled Edit). */
  editBlockedReason?: string | null;
  editing: boolean;
  dirty: boolean;
  saving: boolean;
  onEdit: () => void;
  onDoneEdit: () => void;
  onSave: () => void;
  onRevert: () => void;
  onClose: () => void;
}

export function FileEditControls({
  dirty,
  saving,
  compact = false,
  onRevert,
  onSave,
  onDoneEdit,
}: Pick<FileViewHeaderProps, "dirty" | "saving" | "onRevert" | "onSave" | "onDoneEdit"> & {
  compact?: boolean;
}) {
  const { t } = useTranslation("changes");
  const saveLabel = saving ? t("repoFiles.saving") : t("repoFiles.save");
  const saveTitle = t("repoFiles.saveTitle", { shortcut: formatShortcut(ShortcutId.EditorSave, isMac) });
  return (
    <>
      <button
        type="button"
        onClick={onRevert}
        disabled={!dirty || saving}
        title={t("repoFiles.revert")}
        aria-label={t("repoFiles.revert")}
        className={cn(
          focusRing,
          "flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg text-[12px] font-medium text-neutral-600 hover:bg-black/5 disabled:opacity-40 dark:text-neutral-300 dark:hover:bg-white/5",
          compact ? "w-7 justify-center px-0" : "px-2.5",
        )}
      >
        {compact ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
          </svg>
        ) : (
          t("repoFiles.revert")
        )}
      </button>
      <button
        type="button"
        onClick={onSave}
        disabled={!dirty || saving}
        aria-busy={saving}
        aria-label={saveLabel}
        title={saveTitle}
        className={cn(
          focusRing,
          "flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg bg-[color:var(--accent)] text-[12px] font-semibold text-white hover:brightness-110 disabled:opacity-40",
          compact ? "w-7 justify-center px-0" : "gap-1 px-2.5",
        )}
      >
        {saving && compact ? (
          <InlineSpinner className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <CheckIcon width={compact ? 12 : 11} height={compact ? 12 : 11} className="shrink-0" />
        )}
        {!compact && saveLabel}
      </button>
      <button
        type="button"
        onClick={onDoneEdit}
        disabled={saving}
        title={t("repoFiles.done")}
        aria-label={t("repoFiles.done")}
        className={cn(
          focusRing,
          "flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg text-[12px] font-medium text-neutral-600 hover:bg-black/5 disabled:opacity-40 dark:text-neutral-300 dark:hover:bg-white/5",
          compact ? "w-7 justify-center px-0" : "px-2.5",
        )}
      >
        {compact ? <CloseIcon className="h-3.5 w-3.5 shrink-0" /> : t("repoFiles.done")}
      </button>
    </>
  );
}

/** Width thresholds (px) for progressively compacting the file viewer header. */
const FILE_VIEW_HEADER_BREAKPOINTS = {
  hideStats: 540,
  compactActions: 440,
} as const;

/** The viewer's single header line: file identity + stats on the left, the
 * view/edit controls and close on the right. */
export function FileViewHeader({
  path,
  totalLines,
  size,
  commitContext,
  showPreview,
  mode,
  onMode,
  editable,
  editBlockedReason,
  editing,
  dirty,
  saving,
  onEdit,
  onDoneEdit,
  onSave,
  onRevert,
  onClose,
}: FileViewHeaderProps) {
  const { t } = useTranslation("changes");
  const headerRef = useRef<HTMLElement>(null);
  const headerWidth = useElementWidth(headerRef);
  const showStats = headerWidth === 0 || headerWidth >= FILE_VIEW_HEADER_BREAKPOINTS.hideStats;
  const compactActions = headerWidth > 0 && headerWidth < FILE_VIEW_HEADER_BREAKPOINTS.compactActions;
  return (
    <header
      ref={headerRef}
      className="flex h-12 shrink-0 items-center gap-2 border-b border-black/5 px-3 dark:border-white/5"
    >
      <FileIcon path={path} size={16} />
      <span title={path} className="min-w-0 truncate font-mono text-[12.5px] text-neutral-700 dark:text-neutral-200">
        {path}
      </span>
      {commitContext && (
        <span
          title={t("repoFiles.commitViewTitle", { oid: commitContext })}
          className="flex-none rounded bg-black/[0.06] px-[7px] py-0.5 text-[10px] font-bold tracking-[0.03em] text-neutral-500 dark:bg-white/10 dark:text-neutral-400"
        >
          {commitContext}
        </span>
      )}
      {dirty && (
        <span
          aria-label={t("repoFiles.unsavedChanges")}
          title={t("repoFiles.unsavedChanges")}
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
        />
      )}
      {showStats && totalLines != null && size != null && (
        <span className="shrink-0 whitespace-nowrap text-[11px] text-neutral-400">
          {t("repoFiles.stats", { lines: formatNumber(totalLines), size: formatBytes(size) })}
        </span>
      )}

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {showPreview && !editing && <ModeToggle mode={mode} onMode={onMode} />}

        {editing ? (
          <FileEditControls
            dirty={dirty}
            saving={saving}
            compact={compactActions}
            onRevert={onRevert}
            onSave={onSave}
            onDoneEdit={onDoneEdit}
          />
        ) : (
          (editable || editBlockedReason) &&
          mode === FileViewMode.Source && (
            <button
              type="button"
              onClick={editable ? onEdit : undefined}
              disabled={!editable}
              aria-label={t("repoFiles.edit")}
              title={editBlockedReason ?? t("repoFiles.edit")}
              className={cn(
                "flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg text-[12px] font-medium text-neutral-600 hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-40 dark:text-neutral-300 dark:hover:bg-white/5",
                compactActions ? "w-7 justify-center px-0" : "gap-1 px-2.5",
                focusRing,
              )}
            >
              <EditIcon width={12} height={12} className="shrink-0" />
              {!compactActions && t("repoFiles.edit")}
            </button>
          )
        )}

        <button
          type="button"
          onClick={onClose}
          // Frozen during a save so a discard confirm can't claim the edits were
          // dropped while the in-flight write actually commits them to disk.
          disabled={saving}
          aria-label={t("repoFiles.closeFile")}
          title={editing ? t("repoFiles.closeFile") : t("repoFiles.closeFileTitle")}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-neutral-400 hover:bg-black/5 hover:text-neutral-600 disabled:opacity-40 dark:hover:bg-white/5 dark:hover:text-neutral-200"
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
