import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DiffLine } from "@/lib/api";
import { fileWriteGuard } from "@/lib/advancedRepoState";
import { isMarkdownPath, isRemoteLocator } from "@/lib/paths";
import { t as i18nT } from "@/lib/i18n";
import { ChangesView } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { overlayOpen, useUi } from "@/store/ui";
import { IncludeReview } from "./include-diff/IncludeReview";
import { BinaryDiff } from "./BinaryDiff";
import { MarkdownPreview } from "./markdown-preview";
import { HandToAgentBar } from "./comments";
import { reviewSurface } from "./reviewSurface";
import { type HunkActionApi } from "./hunkActions";
import { emptyDiffNotice } from "./diffRows";
import { EmptyDiff } from "./EmptyDiff";
import { ReviewHeader, type MdView } from "./ReviewHeader";
import { SplitDiff } from "./SplitDiff";
import { UnifiedDiff } from "./UnifiedDiff";

export function ReviewWorkspace({ onBack }: { onBack?: () => void }) {
  const { t } = useTranslation("review");
  const fileDiff = useRepo((state) => state.fileDiff);
  const diffLoading = useRepo((state) => state.diffLoading);
  const selectedFile = useRepo((state) => state.selectedFile);
  const applyHunk = useRepo((state) => state.applyHunk);
  const applyLine = useRepo((state) => state.applyLine);
  const clearSelectedFile = useRepo((state) => state.clearSelectedFile);
  const openRepoFile = useRepo((state) => state.openRepoFile);
  const selectedCommit = useRepo((state) => state.selectedCommit);
  const selectionDiff = useRepo((state) => state.selectionDiff);
  const changes = useRepo((state) => state.changes);
  // The layout is a persisted preference, not view state: it must survive
  // remounts and restarts, so it lives in the ui store (GL: issue #687).
  const mode = useUi((state) => state.diffMode);
  const setMode = useUi((state) => state.setDiffMode);
  const changesView = useUi((state) => state.changesView);
  // Sticky across file switches like `diffMode`; only the Include diff reads it.
  const [wholeFile, setWholeFile] = useState(false);
  // Sticky across file switches (like `mode`): browsing several .md files keeps
  // the chosen view; non-markdown files simply ignore it.
  const [mdView, setMdView] = useState<MdView>("code");
  const markdown = !!fileDiff && !fileDiff.binary && isMarkdownPath(fileDiff.path);
  // Notes are scoped to the diff surface — and, for the working tree, to the
  // staged vs unstaged source — so a comment never reattaches to the same file
  // viewed in a different diff. A committed file shown as part of a multi-commit
  // selection scopes to the whole selection (matching StackedReview), not the
  // focus commit, since the diff is the union — not that one commit's.
  const surface = reviewSurface(
    selectedFile,
    selectedCommit,
    selectionDiff?.commits ?? null,
    selectionDiff?.workingBase ?? null,
  );
  // Which statuses stage whole-file only (renames, copies, untracked…) is
  // `hunkPatchUnavailableReason`'s call; here only the write guard withholds
  // the controls outright.
  const changeFile =
    selectedFile && selectedFile.source !== "commit"
      ? changes[selectedFile.source].find((f) => f.path === selectedFile.path)
      : undefined;
  const writeGuard = fileWriteGuard(changeFile, changes);
  const hunkAction: HunkActionApi | null =
    selectedFile && selectedFile.source !== "commit" && !writeGuard
      ? {
          source: selectedFile.source,
          onApply: (hunkIndex: number, expectedHeader: string, expectedBody: string) =>
            applyHunk(
              selectedFile.path,
              selectedFile.source === "staged",
              hunkIndex,
              expectedHeader,
              expectedBody,
            ),
          onApplyLine: (hunkIndex: number, lineIndex: number, line: DiffLine) =>
            applyLine(selectedFile.path, selectedFile.source === "staged", hunkIndex, lineIndex, line),
        }
      : null;

  // Esc backs out the same way the header's back button does — the shared
  // convention for closing a diff (issue #687). Wherever focus sits: keyboard
  // navigation parks focus on rows, not buttons. Capture phase so the key lands
  // here ahead of anything that stops it mid-flight, standing down while an
  // overlay owns the keyboard (that layer's own Escape must win) and while
  // focus sits in text entry or the terminal, whose Escape means something
  // else (cancel a draft, reach the shell).
  const back = onBack ?? clearSelectedFile;
  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || overlayOpen(useUi.getState())) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.closest("input, textarea, select, [contenteditable]") ||
          target.closest("[data-terminal-host]"))
      )
        return;
      e.preventDefault();
      back();
    };
    document.addEventListener("keydown", onEscape, true);
    return () => document.removeEventListener("keydown", onEscape, true);
  }, [back]);

  // Changes tab, Include view: a working-tree file shows its HEAD-to-working-tree
  // diff with per-difference include controls instead of one bucket's diff.
  if (onBack && selectedFile && selectedFile.source !== "commit" && changesView === ChangesView.Include) {
    return (
      <IncludeReview
        path={selectedFile.path}
        mode={mode}
        onModeChange={setMode}
        wholeFile={wholeFile}
        onWholeFileChange={setWholeFile}
        onBack={onBack}
      />
    );
  }

  // Edit hands the file to the Files-tab editor. Remote repositories are
  // read-only there (the store refuses the edit), so the button disables with
  // that reason rather than opening a dead end; binary diffs hide the button —
  // the editor refuses binary targets outright.
  const repoPath = useRepo.getState().summary?.path ?? null;
  const remote = !!repoPath && isRemoteLocator(repoPath);
  const openInEditor =
    selectedFile && !fileDiff?.binary
      ? () => void openRepoFile(selectedFile.path, true)
      : undefined;

  return (
    <main className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-black/5 dark:border-white/5 bg-white dark:bg-neutral-800 shadow-sm">
      <ReviewHeader
        file={fileDiff}
        mode={mode}
        onModeChange={setMode}
        markdown={markdown}
        mdView={mdView}
        onMdViewChange={setMdView}
        onBack={onBack ?? clearSelectedFile}
        onEdit={openInEditor}
        editDisabled={remote}
        editDisabledReason={remote ? i18nT("errors:files.remoteReadOnly") : null}
      />

      {diffLoading ? (
        <EmptyDiff title={t("workspace.loadingDiff")} />
      ) : !fileDiff ? (
        <EmptyDiff title={t("workspace.selectFile")} />
      ) : fileDiff.binary ? (
        <BinaryDiff diff={fileDiff} className="min-h-0 flex-1 overflow-auto" />
      ) : markdown && mdView === "preview" ? (
        <MarkdownPreview diff={fileDiff} source={selectedFile?.source ?? "commit"} />
      ) : fileDiff.hunks.length === 0 ? (
        <EmptyDiff title={emptyDiffNotice(fileDiff.status)} />
      ) : mode === "split" ? (
        <SplitDiff file={fileDiff} hunkAction={hunkAction} surface={surface} />
      ) : (
        <UnifiedDiff file={fileDiff} hunkAction={hunkAction} surface={surface} />
      )}

      <HandToAgentBar surfaces={[surface]} />
    </main>
  );
}
