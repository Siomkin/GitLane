import { useTranslation } from "react-i18next";
import type { FileDiff } from "@/lib/api";
import { cn } from "@/lib/cn";
import { basename, dirname } from "@/lib/paths";
import { type DiffMode, focusRing } from "@/lib/ui";
import { FileIcon } from "@/components/ui/FileIcon";
import { CodeIcon, EditIcon, EyeIcon } from "@/components/ui/icons";
import { ShortcutHint } from "@/components/ui/ShortcutHint";
import { StatusPill } from "@/components/ui/StatusBadge";
import { ChangeCounts } from "@/components/ui/ChangeCounts";
import { DiffContextToggle } from "./DiffContextToggle";
import { DiffWhitespaceSelect } from "./DiffWhitespaceSelect";
import { FileEditControls } from "@/features/repo-files/file-workspace/FileViewHeader";
import { useRepo } from "@/store/repo";
import { isFileViewDirty } from "@/store/fileViewState";

export type { DiffMode };

/** How a markdown file is shown: the raw diff ("code") or rendered ("preview"). */
export type MdView = "code" | "preview";

export function ReviewHeader({
  file,
  mode,
  onModeChange,
  markdown,
  mdView,
  onMdViewChange,
  onBack,
  onEdit,
  inline = false,
  editDisabled,
  editDisabledReason,
}: {
  file: FileDiff | null;
  mode: DiffMode;
  onModeChange: (mode: DiffMode) => void;
  markdown: boolean;
  mdView: MdView;
  onMdViewChange: (view: MdView) => void;
  onBack: () => void;
  /** Open this file in the in-app editor (issue #687 item 3). Absent when no
   * file is selected, and for binary diffs the editor can never open. */
  onEdit?: () => void;
  inline?: boolean;
  editDisabled?: boolean;
  editDisabledReason?: string | null;
}) {
  const { t } = useTranslation(["review", "changes"]);
  const view = useRepo((state) => state.fileView?.surface === "diff" ? state.fileView : null);
  const editing = !!view?.edit;
  const dirty = isFileViewDirty(view);
  const previewing = markdown && mdView === "preview";
  const showLayoutToggle = !editing && !file?.binary && !previewing;
  const hasViewToggle = markdown || showLayoutToggle;
  const showEdit = !!file && !file.binary && !!onEdit;
  const headerPath = editing ? view.path : (file?.path ?? null);
  return (
    <div className="flex h-12 flex-none items-center gap-2.5 border-b border-black/5 dark:border-white/5 px-4">
      {headerPath && (
        <>
          <span className="text-[color:var(--accent)]">
            <FileIcon path={headerPath} size={20} />
          </span>
          <span className="text-[14px] font-semibold text-neutral-800 dark:text-neutral-100">{basename(headerPath)}</span>
          <span className="min-w-0 truncate text-[12px] text-neutral-400">{dirname(headerPath)}</span>
          {!editing && file && (
            <>
              <StatusPill status={file.status} />
              <ChangeCounts add={file.add} del={file.del} binary={file.binary} className="text-xs" />
            </>
          )}
        </>
      )}
      {/* View toggles first, then a subtle divider, then actions (Edit, Graph)
          all inside one right-aligned group so controls stay anchored to the
          right edge regardless of filename width or binary/preview state. */}
      <div className="ml-auto flex items-center gap-2">
        {editing && (
          <>
            {dirty && <span aria-label={t("changes:repoFiles.unsavedChanges")} className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
            <FileEditControls
              dirty={dirty}
              saving={view.edit!.saving}
              onRevert={useRepo.getState().revertFileEdit}
              onSave={useRepo.getState().saveFileEdit}
              onDoneEdit={useRepo.getState().closeInlineDiffEdit}
            />
          </>
        )}
        {markdown && !editing && (
          <div className="flex p-0.5 rounded-lg bg-black/[0.06] dark:bg-white/[0.06] text-[12px]">
            <button type="button"
              className={cn(modeButton(mdView === "code"), "flex items-center gap-1.5")}
              title={t("header.showRawDiff")}
              onClick={() => onMdViewChange("code")}
            >
              <CodeIcon width={13} height={13} />
              {t("header.code")}
            </button>
            <button type="button"
              className={cn(modeButton(mdView === "preview"), "flex items-center gap-1.5")}
              title={t("header.renderMarkdown")}
              onClick={() => onMdViewChange("preview")}
            >
              <EyeIcon width={13} height={13} />
              {t("header.preview")}
            </button>
          </div>
        )}
        {/* Unified/Split and whitespace filter apply only to text line diffs, so
            both hide while the rendered preview replaces the diff and for binary
            files (which render an image/size card, not line hunks). */}
        {showLayoutToggle && (
          <>
            <DiffWhitespaceSelect size="sm" />
            <DiffContextToggle />
            <div className="flex p-0.5 rounded-lg bg-black/[0.06] dark:bg-white/[0.06] text-[12px]">
              <button type="button" className={modeButton(mode === "unified")} onClick={() => onModeChange("unified")}>
                {t("header.unified")}
              </button>
              <button type="button" className={modeButton(mode === "split")} onClick={() => onModeChange("split")}>
                {t("header.split")}
              </button>
            </div>
          </>
        )}
        {hasViewToggle && !editing && (
          <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-black/10 dark:bg-white/10" />
        )}
        {showEdit && !view && (
          <button type="button"
            className={cn(
              "flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-black/10 dark:border-white/10 text-[12px] font-medium",
              focusRing,
              editDisabled
                ? "cursor-not-allowed opacity-45 text-neutral-500 dark:text-neutral-400"
                : "text-neutral-600 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/5",
            )}
            disabled={editDisabled}
            title={editDisabled ? (editDisabledReason ?? undefined) : t(inline ? "header.inlineEditTitle" : "header.editTitle")}
            aria-label={t("header.edit")}
            onClick={editDisabled ? undefined : onEdit}
          >
            <EditIcon className="w-3.5 h-3.5" />
            {t("header.edit")}
          </button>
        )}
        <button type="button"
          className={cn(
            "flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-black/10 dark:border-white/10 text-[12px] font-medium text-neutral-600 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/5",
            focusRing,
          )}
          title={t("header.graphTitle")}
          onClick={onBack}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3 h-3">
            <path d="m15 18-6-6 6-6" />
          </svg>
          {t("header.graph")}
          <ShortcutHint keys={["Esc"]} />
        </button>
      </div>
    </div>
  );
}

function modeButton(active: boolean) {
  return cn(
    "px-2.5 h-6 rounded-md",
    focusRing,
    active
      ? "bg-white dark:bg-neutral-700 shadow-sm font-medium text-neutral-800 dark:text-neutral-100"
      : "text-neutral-500 dark:text-neutral-400",
  );
}
