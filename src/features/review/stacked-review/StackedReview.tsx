// Stacked all-files review for a single oid (a commit or a stash commit): every
// changed file shown in one scroll with its unified diff. Used by "Review all"
// on a commit and by the stash viewer.

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { summarizeFiles } from "@/lib/changeSummary";
import { useWorkspaceEscape } from "@/hooks/useWorkspaceEscape";
import { returnToGraphGuarded } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { FileListView } from "@/lib/ui";
import { treeOrderedFiles } from "@/features/changes/file-list/commitTree";
import { AiActionId, scopeFromStackedReview } from "@/features/agents/ai-actions";
import { ErrorState } from "@/features/history-inspect/file-history/ErrorState";
import { HandToAgentBar } from "@/features/review/comments";
import { StackedReviewHeader } from "./StackedReviewHeader";
import { stackedReviewSurface } from "./loading/stackedReviewSource";
import { useStackedDiffs } from "./loading/useStackedDiffs";
import { useStackedFiles } from "./loading/useStackedFiles";
import { useVisibleFileRequests } from "./loading/useVisibleFileRequests";
import { useStackedHunkNavigation } from "./navigation/useStackedHunkNavigation";
import { StackedReviewList } from "./StackedReviewList";
import { buildStackedReviewModel } from "./stackedReviewRows";
import { ChangeSource } from "@/store/repoTypes";

export function StackedReview() {
  const { t, i18n } = useTranslation("review");
  const review = useUi((s) => s.stackedReview);
  const openAiActions = useUi((s) => s.openAiActions);
  // The changed-files list view (shared with the inspectors). In Tree mode the
  // stacked sections follow the tree's grouped order, so navigating from the
  // Tree file list lands on the same neighbours here (GL — review-all reorder).
  const fileListView = useUi((s) => s.fileListView);
  const whitespace = useUi((s) => s.diffWhitespace);
  const repoPath = useRepo((s) => s.summary?.path ?? null);
  const selectedPath = useRepo((s) =>
    s.selectedFile?.source === ChangeSource.Commit ? s.selectedFile.path : null,
  );
  const fileSelectionRequestId = useRepo((s) => s.fileSelectionRequestId);
  const surface = stackedReviewSurface(review);

  // Only the file list gates the view; each file's diff then streams into its
  // own section, so the first files are reviewable before the slowest resolves.
  const { files, collapsed, loading, error, attempt, toggle, retry } = useStackedFiles(
    review,
    repoPath,
    selectedPath,
  );
  const { diffs, fullFiles, placeholderSizes, loadFiles, showFull } = useStackedDiffs({
    review,
    repoPath,
    attempt,
    files,
    collapsed,
    whitespace,
  });

  // Order the sections to match the active file-list view: Path keeps the
  // backend (diff) order; Tree groups by directory exactly like the Tree file
  // list, so scrolling and file-to-file navigation stay in step across both.
  const orderedFiles = useMemo(
    () => (fileListView === FileListView.Tree ? treeOrderedFiles(files) : files),
    [fileListView, files],
  );
  const model = useMemo(
    () => buildStackedReviewModel(orderedFiles, collapsed, diffs, fullFiles, placeholderSizes),
    // Re-derive localized row messages when the active UI language changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [collapsed, diffs, orderedFiles, fullFiles, placeholderSizes, i18n.language],
  );
  const hunkNav = useStackedHunkNavigation(
    surface,
    model,
    !!review && !loading,
    selectedPath,
    fileSelectionRequestId,
  );
  const requestVisibleFiles = useVisibleFileRequests(loadFiles, hunkNav.pendingFilePath);

  // Esc backs out the same way the header's Graph button does (issue #687).
  useWorkspaceEscape(() => void returnToGraphGuarded(), !!review);

  if (!review) return null;

  return (
    <main className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-black/5 dark:border-white/5 bg-white dark:bg-neutral-800 shadow-sm">
      <StackedReviewHeader
        title={review.title}
        summary={summarizeFiles(files)}
        onAiActions={() =>
          openAiActions({ ...scopeFromStackedReview(review), action: AiActionId.Short })
        }
        onBack={() => void returnToGraphGuarded()}
        onStepDifference={hunkNav.step}
        differenceNavDisabled={hunkNav.disabled}
      />

      {loading ? (
        <div className="grid min-h-0 flex-1 place-content-center text-sm text-neutral-400">
          {t("stacked.loadingDiffs")}
        </div>
      ) : error ? (
        <div className="min-h-0 flex-1">
          <ErrorState
            title={t("stacked.loadChangesError")}
            message={error}
            onRetry={retry}
          />
        </div>
      ) : files.length === 0 ? (
        <div className="grid min-h-0 flex-1 place-content-center text-sm text-neutral-400">
          {t("stacked.noChanges")}
        </div>
      ) : (
        <StackedReviewList
          model={model}
          surface={surface}
          selectedPath={selectedPath}
          fileSelectionRequestId={fileSelectionRequestId}
          onToggle={toggle}
          onShowFull={showFull}
          onVisibleFiles={requestVisibleFiles}
          scrollToIndex={hunkNav.scrollToIndex}
          scrollToKey={hunkNav.scrollToKey}
        />
      )}

      <HandToAgentBar surfaces={[surface]} />
    </main>
  );
}
