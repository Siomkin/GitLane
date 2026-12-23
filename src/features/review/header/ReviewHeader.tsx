import { useTranslation } from "react-i18next";
import type { FileDiff } from "@/lib/api";
import { cn } from "@/lib/cn";
import { basename, dirname } from "@/lib/paths";
import { type DiffMode, focusRing } from "@/lib/ui";
import { BackToGraphButton } from "@/components/ui/BackToGraphButton";
import { FileIcon } from "@/components/ui/FileIcon";
import { EditIcon } from "@/components/ui/icons";
import { StatusPill } from "@/components/ui/StatusBadge";
import { ChangeCounts } from "@/components/ui/ChangeCounts";
import { DiffContextToggle } from "./controls/DiffContextToggle";
import { DiffWhitespaceSelect } from "./controls/DiffWhitespaceSelect";
import { DiffHunkNavButtons } from "@/features/review/diff-hunk-nav";
import { ReviewHeaderOverflowMenu } from "./controls/ReviewHeaderOverflowMenu";
import { DiffLayoutToggle, MarkdownViewToggle, type MdView } from "./controls/ReviewViewControls";
import { REVIEW_HEADER_TIER, resolveReviewHeaderProfile } from "./layout/reviewHeaderLayout";
import { useReviewHeaderLayout } from "./layout/useReviewHeaderLayout";
import { FileEditControls } from "@/features/repo-files/file-workspace/FileViewHeader";
import { useRepo } from "@/store/repo";
import { isFileViewDirty } from "@/store/fileViewState";

export type { DiffMode, MdView };

const ACTION_BTN =
  "flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg border border-black/10 text-[12px] font-medium dark:border-white/10";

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
  onStepDifference,
  differencePosition,
  differenceNavDisabled,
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
  /** Step to the previous / next hunk in the diff body. */
  onStepDifference?: (step: 1 | -1) => void;
  /** 0-based position among the diff's differences, shown beside the step buttons. */
  differencePosition?: { current: number | null; total: number };
  differenceNavDisabled?: boolean;
}) {
  const { t, i18n } = useTranslation(["review", "changes"]);
  const view = useRepo((state) => (state.fileView?.surface === "diff" ? state.fileView : null));
  const editing = !!view?.edit;
  const dirty = isFileViewDirty(view);
  const saving = !!view?.edit?.saving;
  const previewing = markdown && mdView === "preview";
  const showLayoutToggle = !editing && !file?.binary && !previewing;
  const hasViewToggle = markdown || showLayoutToggle;
  const showEdit = !!file && !file.binary && !!onEdit;
  const headerPath = editing ? view.path : (file?.path ?? null);

  const profile = resolveReviewHeaderProfile({
    showLayoutToggle,
    markdown: markdown && !editing,
    editing,
  });

  const layout = useReviewHeaderLayout({
    locale: i18n.language,
    profile,
    showEdit: showEdit && !view,
    showDifferenceNav: Boolean(onStepDifference),
    dirty,
    saving,
    status: file?.status ?? "",
    add: file?.add ?? 0,
    del: file?.del ?? 0,
    binary: !!file?.binary,
  });

  const compactActions = layout.tier !== REVIEW_HEADER_TIER.Full;
  const compactEditControls = editing && layout.tier === REVIEW_HEADER_TIER.Overflow;
  const overflowViewControls = layout.tier === REVIEW_HEADER_TIER.Overflow && hasViewToggle && !editing;
  const editTitle = editDisabled
    ? (editDisabledReason ?? undefined)
    : t(inline ? "header.inlineEditTitle" : "header.editTitle");

  return (
    <div
      ref={layout.headerRef}
      className="relative flex h-12 flex-none items-center gap-2.5 border-b border-black/5 px-4 dark:border-white/5"
    >
      {headerPath && (
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <span className="shrink-0 text-[color:var(--accent)]">
            <FileIcon path={headerPath} size={20} />
          </span>
          <span
            title={headerPath}
            className="min-w-0 truncate text-[14px] font-semibold text-neutral-800 dark:text-neutral-100"
          >
            {basename(headerPath)}
          </span>
          {layout.showDirname && (
            <span className="min-w-0 truncate text-[12px] text-neutral-400">{dirname(headerPath)}</span>
          )}
          {!editing && file && (
            <>
              {layout.showStatusPill && (
                <span ref={layout.statusPillRef} className="shrink-0">
                  <StatusPill status={file.status} />
                </span>
              )}
              {layout.showChangeCounts && (
                <span ref={layout.changeCountsRef} className="shrink-0">
                  <ChangeCounts add={file.add} del={file.del} binary={file.binary} className="whitespace-nowrap text-xs" />
                </span>
              )}
            </>
          )}
        </div>
      )}
      <div ref={layout.controlsRef} className="ml-auto flex shrink-0 items-center gap-2">
        {onStepDifference && (
          <DiffHunkNavButtons
            onStep={onStepDifference}
            disabled={differenceNavDisabled}
            position={layout.tier === REVIEW_HEADER_TIER.Overflow ? undefined : differencePosition}
          />
        )}
        {editing && (
          <>
            {dirty && (
              <span aria-label={t("changes:repoFiles.unsavedChanges")} className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
            )}
            <FileEditControls
              dirty={dirty}
              saving={saving}
              compact={compactEditControls}
              onRevert={useRepo.getState().revertFileEdit}
              onSave={useRepo.getState().saveFileEdit}
              onDoneEdit={useRepo.getState().closeInlineDiffEdit}
            />
          </>
        )}
        {overflowViewControls ? (
          <ReviewHeaderOverflowMenu
            mode={mode}
            onModeChange={onModeChange}
            markdown={markdown}
            mdView={mdView}
            onMdViewChange={onMdViewChange}
            showLayoutToggle={showLayoutToggle}
          />
        ) : (
          <>
            {markdown && !editing && <MarkdownViewToggle value={mdView} onChange={onMdViewChange} />}
            {showLayoutToggle && (
              <>
                <DiffWhitespaceSelect size="sm" />
                <DiffContextToggle />
                <DiffLayoutToggle value={mode} onChange={onModeChange} />
              </>
            )}
          </>
        )}
        {hasViewToggle && !editing && (
          <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-black/10 dark:bg-white/10" />
        )}
        {showEdit && !view && (
          <button
            type="button"
            className={cn(
              ACTION_BTN,
              compactActions ? "w-7 justify-center px-0" : "gap-1.5 px-2.5",
              focusRing,
              editDisabled
                ? "cursor-not-allowed text-neutral-500 opacity-45 dark:text-neutral-400"
                : "text-neutral-600 hover:bg-black/5 dark:text-neutral-300 dark:hover:bg-white/5",
            )}
            disabled={editDisabled}
            title={editTitle}
            aria-label={t("header.edit")}
            onClick={editDisabled ? undefined : onEdit}
          >
            <EditIcon className="h-3.5 w-3.5 shrink-0" />
            {!compactActions && t("header.edit")}
          </button>
        )}
        <BackToGraphButton
          label={t("header.graph")}
          title={t("header.graphTitle")}
          compact={compactActions}
          size="sm"
          onClick={onBack}
        />
      </div>
    </div>
  );
}
