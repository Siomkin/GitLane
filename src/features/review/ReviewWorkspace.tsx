import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DiffLine } from "@/lib/api";
import { fileWriteGuard } from "@/lib/advancedRepoState";
import { isMarkdownPath } from "@/lib/paths";
import { cn } from "@/lib/cn";
import { t as i18nT } from "@/lib/i18n";
import { ChangesView, DiffWhitespace, StagingGroupBy, focusRing } from "@/lib/ui";
import { useIsRemoteRepo } from "@/hooks/useIsRemoteRepo";
import { useWorkspaceEscape } from "@/hooks/useWorkspaceEscape";
import { selectFileGuarded } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { InlineSplitDiffEditor } from "./inline-edit/InlineSplitDiffEditor";
import { COMMIT_DIFF_ROUTE, commitDiffRouteFromRepo } from "@/store/selection";
import { useUi } from "@/store/ui";
import { IncludeReview } from "./include-diff/IncludeReview";
import { BinaryDiff } from "./BinaryDiff";
import { MarkdownPreview } from "./markdown-preview";
import { HandToAgentBar } from "./comments";
import { reviewSurface } from "./reviewSurface";
import { type HunkActionApi } from "./hunkActions";
import { emptyDiffNotice } from "./diffRows";
import { EmptyDiff } from "./EmptyDiff";
import { ReviewHeader, type MdView } from "./ReviewHeader";
import {
  diffNavigationTargets,
  resolveFocusTarget,
  useHunkNavigation,
} from "./diff-hunk-nav";
import { SplitDiff } from "./SplitDiff";
import { UnifiedDiff } from "./UnifiedDiff";
import type { ContextSource } from "./useContextExpand";
import { useWorkingTreeFilePresence } from "./useWorkingTreeFilePresence";

export function ReviewWorkspace({ onBack }: { onBack?: () => void }) {
  const { t } = useTranslation("review");
  const fileDiff = useRepo((state) => state.fileDiff);
  const diffLoading = useRepo((state) => state.diffLoading);
  const selectedFile = useRepo((state) => state.selectedFile);
  const applyHunk = useRepo((state) => state.applyHunk);
  const applyLine = useRepo((state) => state.applyLine);
  const clearSelectedFile = useRepo((state) => state.clearSelectedFile);
  const openRepoFile = useRepo((state) => state.openRepoFile);
  const repoPath = useRepo((state) => state.summary?.path ?? null);
  const selectedCommit = useRepo((state) => state.selectedCommit);
  const selectedCommits = useRepo((state) => state.selectedCommits);
  const wipSelected = useRepo((state) => state.wipSelected);
  const selectionDiff = useRepo((state) => state.selectionDiff);
  const graph = useRepo((state) => state.graph);
  const rangeSwapped = useRepo((state) => state.rangeSwapped);
  const changes = useRepo((state) => state.changes);
  // The layout is a persisted preference, not view state: it must survive
  // remounts and restarts, so it lives in the ui store (GL: issue #687).
  const mode = useUi((state) => state.diffMode);
  const setMode = useUi((state) => state.setDiffMode);
  const diffWhitespace = useUi((state) => state.diffWhitespace);
  const diffWholeFile = useUi((state) => state.diffWholeFile);
  const selectionView = useUi((state) => state.selectionView);
  const changesView = useUi((state) => state.changesView);
  const stagingGroupBy = useUi((state) => state.stagingGroupBy);
  // Sticky across file switches (like `mode`): browsing several .md files keeps
  // the chosen view; non-markdown files simply ignore it.
  const [mdView, setMdView] = useState<MdView>("code");
  const markdown = !!fileDiff && !fileDiff.binary && isMarkdownPath(fileDiff.path);
  const route = commitDiffRouteFromRepo({
    wipSelected,
    selectedCommit,
    selectedCommits,
    selectionDiff,
    graph,
    selectionView,
    rangeSwapped,
  });
  // Notes are scoped to the diff surface — and, for the working tree, to the
  // staged vs unstaged source — so a comment never reattaches to the same file
  // viewed in a different diff. A committed file shown as part of a multi-commit
  // selection scopes to the whole selection or active range (matching
  // StackedReview), not the focus commit.
  const surface = reviewSurface(
    selectedFile,
    selectedCommit,
    selectionDiff?.commits ?? null,
    selectionDiff?.workingBase ?? null,
    route.kind === COMMIT_DIFF_ROUTE.Range ? { base: route.base, head: route.head } : null,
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
  // convention for closing a diff (issue #687).
  const back = onBack ?? clearSelectedFile;
  const editing = useRepo((state) => state.fileView?.surface === "diff" && !!state.fileView.edit);
  const closeInline = useRepo((state) => state.closeInlineDiffEdit);
  useWorkspaceEscape(editing ? closeInline : back);
  const remote = useIsRemoteRepo();

  // Committed diffs carry historical status, and a staged deletion can still
  // have a gitignored file recreated at the same path on disk. Probe the exact
  // working-tree path directly (8,000-byte binary-sniff cap) instead of
  // trusting historical diff status or the untracked/non-ignored file listing.
  const isIncludeView =
    !!onBack && !!selectedFile && selectedFile.source !== "commit" && changesView === ChangesView.Include;
  const unstagedEntry = selectedFile
    ? changes.unstaged.find((f) => f.path === selectedFile.path)
    : undefined;
  const stagedEntry = selectedFile
    ? changes.staged.find((f) => f.path === selectedFile.path)
    : undefined;
  const stagedDeletionWithoutUnstaged =
    selectedFile?.source === "staged" &&
    !unstagedEntry &&
    (stagedEntry?.status === "D" || (!stagedEntry && fileDiff?.status === "D"));
  const needsDiskProbe =
    !isIncludeView &&
    !!selectedFile &&
    !remote &&
    !fileDiff?.binary &&
    (selectedFile.source === "commit" || stagedDeletionWithoutUnstaged);
  const { status: diskPresence, verifyNow } = useWorkingTreeFilePresence(
    repoPath,
    selectedFile?.path ?? null,
    changes,
    needsDiskProbe,
  );

  const navTargets = useMemo(() => diffNavigationTargets(fileDiff), [fileDiff]);
  const showHunkNav =
    !editing &&
    !isIncludeView &&
    !diffLoading &&
    navTargets.length > 0 &&
    !(markdown && mdView === "preview");
  const hunkNav = useHunkNavigation(fileDiff, navTargets.length, showHunkNav);
  const hunkFocus = resolveFocusTarget(navTargets, hunkNav.index, hunkNav.requestId);

  // Changes tab, Include view: a working-tree file shows its HEAD-to-working-tree
  // diff with per-difference include controls instead of one bucket's diff.
  if (editing) {
    return (
      <main className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-black/5 bg-white dark:border-white/5 dark:bg-neutral-800">
        <ReviewHeader
          file={fileDiff}
          mode="split"
          onModeChange={setMode}
          markdown={false}
          mdView="code"
          onMdViewChange={setMdView}
          onBack={onBack ?? closeInline}
        />
        <InlineSplitDiffEditor />
      </main>
    );
  }
  if (isIncludeView) {
    return (
      <IncludeReview
        path={selectedFile.path}
        mode={mode}
        onModeChange={setMode}
        onBack={onBack}
      />
    );
  }

  const showingWhole = Boolean(fileDiff?.wholeFile);
  const wholeFileTooLong =
    diffWholeFile &&
    !diffLoading &&
    !!fileDiff &&
    !fileDiff.wholeFile &&
    !fileDiff.binary &&
    fileDiff.status !== "U" &&
    fileDiff.hunks.length > 0 &&
    !(markdown && mdView === "preview");
  const effectiveHunkAction = showingWhole ? null : hunkAction;
  const contextSource: ContextSource =
    selectedFile?.source === "staged"
      ? "staged"
      : selectedFile?.source === "unstaged"
        ? "unstaged"
        : route.kind === COMMIT_DIFF_ROUTE.WorkingUnion
          ? "unstaged"
          : route.kind === COMMIT_DIFF_ROUTE.Selection
            ? { kind: "selection", commits: route.commits, whitespace: diffWhitespace }
            : "commit";

  // Edit hands the file to the Files-tab editor, which always reads the current
  // working tree. When a disk probe is required, wait for its result before
  // enabling Edit so missing paths never open a read-error screen.
  const workingTreeDeleted =
    !needsDiskProbe &&
    (unstagedEntry ? unstagedEntry.status === "D" : fileDiff?.status === "D");
  const showPartialStageSwitcher =
    changesView !== ChangesView.Include &&
    stagingGroupBy === StagingGroupBy.TrackedUntracked &&
    !!unstagedEntry &&
    !!stagedEntry &&
    (selectedFile?.source === "unstaged" || selectedFile?.source === "staged");

  const editDisabledReason = remote
    ? i18nT("errors:files.remoteReadOnly")
    : needsDiskProbe
      ? diskPresence === "checking"
        ? t("include.editDisabledLoading")
        : diskPresence === "binary"
          ? t("include.editDisabledBinary")
          : diskPresence === "missing"
            ? t("include.editDisabledDeleted")
            : diskPresence === "error"
              ? i18nT("changes:repoFiles.readError")
              : null
      : workingTreeDeleted
        ? t("include.editDisabledDeleted")
        : null;
  const openInEditor =
    selectedFile && !fileDiff?.binary
      ? () => {
          const targetPath = selectedFile.path;
          if (selectedFile.source === "unstaged") {
            void useRepo.getState().openInlineDiffEdit(targetPath, "index");
            return;
          }
          if (!needsDiskProbe) {
            void openRepoFile(targetPath, true);
            return;
          }
          const targetRepo = repoPath;
          void verifyNow().then((status) => {
            if (status !== "present") return;
            const current = useRepo.getState();
            if (current.summary?.path !== targetRepo || current.selectedFile?.path !== targetPath) return;
            void openRepoFile(targetPath, true);
          });
        }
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
        onBack={back}
        inline={selectedFile?.source === "unstaged"}
        onEdit={openInEditor}
        editDisabled={!!editDisabledReason}
        editDisabledReason={editDisabledReason}
        onStepDifference={showHunkNav ? hunkNav.step : undefined}
      />

      {showPartialStageSwitcher && selectedFile && (
        <div className="flex h-8 flex-none items-center border-b border-black/5 px-4 dark:border-white/5">
          <div
            role="group"
            aria-label={t("diffSide.switcherAria")}
            className="flex rounded-lg bg-black/[0.06] p-0.5 text-[12px] dark:bg-white/[0.06]"
          >
            {(
              [
                ["unstaged", t("diffSide.unstaged")],
                ["staged", t("diffSide.staged")],
              ] as const
            ).map(([side, label]) => {
              const active = selectedFile.source === side;
              return (
                <button
                  key={side}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (!active) void selectFileGuarded(selectedFile.path, side);
                  }}
                  className={cn(
                    "h-6 cursor-pointer rounded-md px-2.5 transition-colors",
                    focusRing,
                    active
                      ? "bg-white font-medium text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
                      : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {wholeFileTooLong && (
        <div className="flex h-8 flex-none items-center border-b border-black/5 px-4 text-[12px] text-neutral-500 dark:border-white/5 dark:text-neutral-400">
          {t("diff.wholeFileTooLargeNotice")}
        </div>
      )}

      {hunkAction &&
        showingWhole &&
        fileDiff &&
        !fileDiff.binary &&
        fileDiff.hunks.length > 0 &&
        !(markdown && mdView === "preview") && (
          <div className="flex h-8 flex-none items-center border-b border-black/5 px-4 text-[12px] text-neutral-500 dark:border-white/5 dark:text-neutral-400">
            {t("diff.wholeFileStagingNotice")}
          </div>
        )}

      {effectiveHunkAction &&
        diffWhitespace !== DiffWhitespace.None &&
        fileDiff &&
        !fileDiff.binary &&
        fileDiff.hunks.length > 0 &&
        !(markdown && mdView === "preview") && (
          <div className="flex h-8 flex-none items-center border-b border-black/5 px-4 text-[12px] text-neutral-500 dark:border-white/5 dark:text-neutral-400">
            {t("hunkUnavailable.whitespaceIgnored")}
          </div>
        )}

      {diffLoading ? (
        <EmptyDiff title={t("workspace.loadingDiff")} />
      ) : !fileDiff ? (
        <EmptyDiff title={t("workspace.selectFile")} />
      ) : fileDiff.binary ? (
        <BinaryDiff
          diff={fileDiff}
          className="min-h-0 flex-1 overflow-auto"
          contextSource={contextSource}
        />
      ) : markdown && mdView === "preview" ? (
        <MarkdownPreview diff={fileDiff} source={contextSource} />
      ) : fileDiff.hunks.length === 0 ? (
        <EmptyDiff title={emptyDiffNotice(fileDiff.status, fileDiff.whitespaceOnly)} />
      ) : mode === "split" ? (
        <SplitDiff
          file={fileDiff}
          hunkAction={effectiveHunkAction}
          surface={surface}
          focus={hunkFocus}
          hideHunkHeaders={showingWhole}
          dimContext={showingWhole}
          repoPath={repoPath}
          contextSource={contextSource}
        />
      ) : (
        <UnifiedDiff
          file={fileDiff}
          hunkAction={effectiveHunkAction}
          surface={surface}
          focus={hunkFocus}
          hideHunkHeaders={showingWhole}
          dimContext={showingWhole}
          repoPath={repoPath}
          contextSource={contextSource}
        />
      )}

      <HandToAgentBar surfaces={[surface]} />
    </main>
  );
}
