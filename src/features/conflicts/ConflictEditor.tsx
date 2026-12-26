import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { OperationFile } from "@/store/repo";
import type { FileResolutionState } from "./conflict-workspace/conflictWorkspaceModel";
import type { SplitModel } from "./conflict-workspace/useSplitModel";
import type { ThreeWayModel } from "./conflict-workspace/useThreeWayModel";
import { ConflictEditorHeader } from "./ConflictEditorHeader";
import { TextFooter, WholeFileFooter } from "./ConflictEditorFooter";
import type { HunkChoice, Region, WholeDecision } from "./conflictModel";
import { InlineConflict } from "./InlineConflict";
import { SplitConflict } from "./SplitConflict";
import { StagedResult } from "./StagedResult";
import { stripCr } from "./three-way/lineDiff";
import { BaseDrawer, ThreeWayConflict, type RevealRow } from "./three-way";
import type { EditorMode } from "./useConflictResolver";
import { WholeFileConflict } from "./WholeFileConflict";

export const ConflictEditor = ({
  file,
  files,
  regions,
  state,
  tooLarge,
  content,
  loading,
  mode,
  onMode,
  threeWay,
  split,
  choiceFor,
  oursSub,
  theirsSub,
  listCollapsed,
  onToggleList,
  onSelectFile,
  autoNext,
  hasNext,
  onToggleAutoNext,
  onDecide,
  onUndo,
  onMarkResolved,
  onUnstage,
  onAcceptSide,
}: {
  file: OperationFile;
  files: OperationFile[];
  regions: Region[];
  state: FileResolutionState;
  /** The content is past the read cap (it also comes back binary) — the
   * whole-file picker says so instead of "binary". */
  tooLarge: boolean;
  /** The file's current worktree text — the staged result once resolved, so the
   * pane can show what was staged instead of an empty box. */
  content: string | null;
  loading: boolean;
  mode: EditorMode;
  onMode: (mode: EditorMode) => void;
  threeWay: ThreeWayModel;
  split: SplitModel;
  /** The one choice recorded for a hunk, if any (whole side or custom text). */
  choiceFor: (idx: number) => HunkChoice | undefined;
  oursSub: string;
  theirsSub: string;
  listCollapsed: boolean;
  onToggleList: () => void;
  onSelectFile: (path: string) => void;
  autoNext: boolean;
  hasNext: boolean;
  onToggleAutoNext: () => void;
  onDecide: (idx: number, decision: WholeDecision) => void;
  onUndo: (idx: number) => void;
  onMarkResolved: () => void;
  onUnstage: () => void;
  onAcceptSide: (side: "ours" | "theirs") => void;
}) => {
  const { t } = useTranslation("conflicts");
  const [baseOpen, setBaseOpen] = useState(false);
  const revealRef = useRef<RevealRow | null>(null);
  const conflicts = threeWay.layout.items.filter((item) => item.conflictNo !== null);
  const [focused, setFocused] = useState(1);
  // The count can shrink while the file stays open (an external edit), so the
  // raw position is clamped here instead of corrected in an effect.
  const current = Math.min(focused, Math.max(conflicts.length, 1));

  const { staged, resolved, wholeFile, malformed } = state;
  const editable = !wholeFile && !staged;
  const showThreeWay = editable && !loading && content !== null && mode === "three-way";
  const rewrite = threeWay.layout.items.find((item) => item.rewrite);
  const unresolved = conflicts.filter((item) => !item.decided).length;
  const status = staged
    ? { label: t("editor.status.resolved"), className: "bg-[var(--accent-soft)] text-[color:var(--accent)]" }
    : resolved
      ? { label: t("editor.status.readyToStage"), className: "bg-sky-100 text-sky-600 dark:bg-sky-400/15 dark:text-sky-300" }
      : { label: t("editor.status.conflicted"), className: "bg-amber-100 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300" };

  const go = (delta: 1 | -1) => {
    const next = Math.min(Math.max(current + delta, 1), conflicts.length);
    setFocused(next);
    revealRef.current?.(conflicts[next - 1].top);
  };

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800">
      <ConflictEditorHeader
        file={file}
        files={files}
        status={status}
        mode={editable ? mode : null}
        onMode={onMode}
        tools={
          showThreeWay
            ? {
                pending: state.pending,
                unresolved,
                current,
                total: conflicts.length,
                baseOpen,
                auto: threeWay.auto,
                onAutoResolve: threeWay.onAutoResolve,
                onUndoAuto: threeWay.onUndoAuto,
                onApplyPending: threeWay.onApplyPending,
                onTakeAll: threeWay.onTakeAll,
                onToggleBase: () => setBaseOpen((open) => !open),
                onGo: go,
              }
            : null
        }
        listCollapsed={listCollapsed}
        onToggleList={onToggleList}
        onSelectFile={onSelectFile}
      />

      <div className="flex min-h-0 flex-1 flex-col">
        {staged ? (
          // Show what was staged — an empty pane hides the one thing the user
          // wants to check after resolving (their own picks or an agent's).
          content ? (
            <StagedResult text={content} />
          ) : (
            <div className="grid flex-1 place-content-center px-6 text-center text-[13px] text-neutral-400">
              {loading ? t("editor.stagedLoading") : t("editor.stagedEmpty")}
            </div>
          )
        ) : wholeFile ? (
          <WholeFileConflict
            file={file}
            tooLarge={tooLarge}
            oursSub={oursSub}
            theirsSub={theirsSub}
            onAcceptSide={onAcceptSide}
          />
        ) : loading ? (
          <div className="px-4 py-3 text-xs text-neutral-400">{t("editor.loading")}</div>
        ) : content === null ? null : showThreeWay ? (
          <>
            <ThreeWayConflict
              path={file.path}
              layout={threeWay.layout}
              oursSub={oursSub}
              theirsSub={theirsSub}
              unresolved={unresolved}
              total={conflicts.length}
              actions={threeWay.actions}
              onFocusConflict={setFocused}
              revealRef={revealRef}
            />
            {baseOpen && (
              <BaseDrawer
                path={file.path}
                item={conflicts[current - 1]}
                total={conflicts.length}
                noAncestor={threeWay.noAncestor}
                onClose={() => setBaseOpen(false)}
              />
            )}
          </>
        ) : mode === "split" ? (
          <SplitConflict
            {...split}
            oursSub={oursSub}
            theirsSub={theirsSub}
            onUndo={onUndo}
            fileEdit={
              rewrite && {
                lines: rewrite.result.map(stripCr),
                onEdit: (lines) => threeWay.actions.onEdit(rewrite, lines),
                onUndo: () => threeWay.actions.onUndo(rewrite),
              }
            }
          />
        ) : (
          <InlineConflict
            regions={regions}
            oursSub={oursSub}
            theirsSub={theirsSub}
            choiceFor={choiceFor}
            onDecide={onDecide}
            onUndo={onUndo}
          />
        )}

        {wholeFile ? (
          <WholeFileFooter staged={staged} onUnstage={onUnstage} onMarkResolved={onMarkResolved} />
        ) : (
          <TextFooter
            decided={state.decided}
            total={state.totalHunks}
            pending={state.pending}
            resolved={resolved}
            malformed={malformed}
            staged={staged}
            autoNext={autoNext}
            hasNext={hasNext}
            onToggleAutoNext={onToggleAutoNext}
            onUnstage={onUnstage}
            onMarkResolved={onMarkResolved}
          />
        )}
      </div>
    </section>
  );
};
