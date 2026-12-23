// Stacked all-files review for a single oid (a commit or a stash commit): every
// changed file shown in one scroll with its unified diff. Used by "Review all"
// on a commit and by the stash viewer.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
// eslint-disable-next-line no-restricted-imports -- local read-only multi-file review fetch, disposable probe (architecture-rules-react.md §1)
import { api, type FileChange } from "@/lib/api";
import { summarizeFiles } from "@/lib/changeSummary";
import { useLazyDiffs } from "@/hooks/useLazyDiffs";
import { useWorkspaceEscape } from "@/hooks/useWorkspaceEscape";
import { returnToGraphGuarded } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { FileListView } from "@/lib/ui";
import { treeOrderedFiles } from "@/features/changes/file-list/commitTree";
import { AiActionId, scopeFromStackedReview } from "@/features/agents/ai-actions";
import { ErrorState } from "@/features/history-inspect/file-history/ErrorState";
import { HandToAgentBar } from "@/features/review/comments";
import { commitSurface, rangeSurface, selectionSurface } from "@/features/review/reviewSurface";
import { StackedReviewHeader } from "./StackedReviewHeader";
import { useStackedHunkNavigation } from "./navigation/useStackedHunkNavigation";
import { StackedReviewList } from "./StackedReviewList";
import {
  buildStackedReviewModel,
  estimatedDiffBodySize,
  stackedDiffKey,
} from "./stackedReviewRows";
import { ChangeSource } from "@/store/repoTypes";

/** Changed-line count above which a file starts collapsed, so a lockfile-sized
 * diff doesn't mount thousands of rows (or get fetched) until asked for. */
const LARGE_DIFF_LINES = 500;

/** Lockfiles / generated artifacts: large, rarely the point of a review, so they
 * start collapsed regardless of size. */
const GENERATED_FILE =
  /(^|\/)(bun\.lock|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|composer\.lock|go\.sum|Gemfile\.lock|poetry\.lock)$|\.min\.(js|css)$|\.map$/i;

/** Loaded file bodies retained while scrolling. Offscreen overflow entries are
 * replaced by numeric height placeholders and re-fetched on revisit. */
export const MAX_CACHED_STACKED_DIFFS = 24;

function startsCollapsed(file: FileChange): boolean {
  return file.add + file.del > LARGE_DIFF_LINES || GENERATED_FILE.test(file.path);
}

export function StackedReview() {
  const { t, i18n } = useTranslation("review");
  const review = useUi((s) => s.stackedReview);
  const openAiActions = useUi((s) => s.openAiActions);
  // The changed-files list view (shared with the inspectors). In Tree mode the
  // stacked sections follow the tree's grouped order, so navigating from the
  // Tree file list lands on the same neighbours here (GL — review-all reorder).
  const fileListView = useUi((s) => s.fileListView);
  const diffWhitespace = useUi((s) => s.diffWhitespace);
  const summary = useRepo((s) => s.summary);
  const selectedFile = useRepo((s) => s.selectedFile);
  const fileSelectionRequestId = useRepo((s) => s.fileSelectionRequestId);
  const [files, setFiles] = useState<FileChange[]>([]);
  const [listLoading, setListLoading] = useState(true);
  // A failed file-list read, shown with Retry rather than as "No changes.";
  // bumping `listAttempt` re-runs the fetch.
  const [listError, setListError] = useState<string | null>(null);
  const [listAttempt, setListAttempt] = useState(0);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  // Files the reviewer chose to see in full after the backend truncated a large
  // diff. Their fetch re-keys (`path:full`) so the cache holds a distinct entry.
  const [fullFiles, setFullFiles] = useState<Set<string>>(new Set());
  const [placeholderSizes, setPlaceholderSizes] = useState<Record<string, number>>({});
  // Per-file diff cache. Keyed by path, which is *not* content-stable across
  // commits, so we reset() on every review change to drop the previous
  // commit's cache and invalidate its in-flight fetches.
  const { diffs, ensure, retainQueued, evict, reset } = useLazyDiffs();

  const path = summary?.path ?? null;
  // Notes are scoped to this review (a commit, a base..head range, or a selection).
  // The shared constructors in reviewSurface.ts own the encoding — including the
  // selection sort that keeps the key order-independent — so the same pick made
  // in the single-file review joins the identical surface. Both this key and the
  // file-list fetch below switch on the same `kind`, so they cannot point at
  // different diffs. Unlike the single-file review, a selection here never
  // carries a `:working:` arm (a WIP selection routes to the compare surface
  // instead) and only this view emits `range:`.
  const surface =
    review?.kind === "selection"
      ? selectionSurface(review.commits)
      : review?.kind === "range"
        ? rangeSurface(review.base, review.head)
        : commitSurface(review?.oid);

  // Fetch the file list for this review; reset the diff cache + collapse.
  useEffect(() => {
    if (!review || !path) return;
    let cancelled = false;
    setListLoading(true);
    setListError(null);
    reset();
    setFullFiles(new Set());
    setPlaceholderSizes({});
    (async () => {
      try {
        // Selection mode unions a multi-commit pick; range mode diffs base..head;
        // otherwise it's a single commit/stash.
        const list =
          review.kind === "selection"
            ? await api.selectionDiff(path, review.commits)
            : review.kind === "range"
              ? await api.diffRange(path, review.base, review.head)
              : await api.commitFiles(path, review.oid);
        if (!cancelled) {
          setFiles(list);
          // Large/generated files start collapsed so they aren't fetched or
          // mounted until the reviewer opens them.
          setCollapsed(
            Object.fromEntries(list.filter(startsCollapsed).map((f) => [f.path, true])),
          );
        }
      } catch (e) {
        if (!cancelled) {
          setFiles([]);
          setCollapsed({});
          setListError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        if (!cancelled) setListLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [review, path, reset, listAttempt]);

  // Only the file list gates the view; each file's diff then streams into its
  // own section, so the first files are reviewable before the slowest resolves.
  const loading = listLoading;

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
    selectedFile?.source === ChangeSource.Commit ? selectedFile.path : null,
    fileSelectionRequestId,
  );
  const pendingNavFile = hunkNav.pendingFilePath;

  // The last window the virtualizer reported, replayed by the effect below when
  // a diff settles or a pending hunk-navigation target changes outside a scroll.
  const lastViewportRef = useRef<{
    visiblePaths: string[];
    measureFileBody?: (filePath: string) => number | null;
  } | null>(null);

  // The virtual list reports only the viewport + overscan paths. This keeps a
  // 200-file review from immediately fetching every small file; expanding or
  // navigating to a file re-runs the callback with that path in the window.
  const requestVisibleFiles = useCallback(
    (visiblePaths: string[], measureFileBody?: (filePath: string) => number | null) => {
      if (!path || !review) return;
      lastViewportRef.current = { visiblePaths, measureFileBody };
      // Keep `visiblePaths`' viewport order (top-to-bottom) — the FIFO fetch
      // queue then loads sections in the order they're read. In Tree mode that
      // order differs from the backend `files` order, so map through it rather
      // than `files.filter`, which would re-impose the backend order.
      const byPath = new Map(files.map((file) => [file.path, file]));
      const requestedPaths =
        pendingNavFile && !visiblePaths.includes(pendingNavFile)
          ? [pendingNavFile, ...visiblePaths]
          : visiblePaths;
      const visibleFiles = requestedPaths
        .map((filePath) => byPath.get(filePath))
        .filter((file): file is FileChange => !!file && !collapsed[file.path]);
      const visibleKeys = new Set(
        visibleFiles.map((file) => stackedDiffKey(file.path, fullFiles)),
      );
      // Requests that have not started are cheap to discard. Keep active IPC
      // work capacity-bound, but do not let an old viewport stay ahead of the
      // user's current viewport in the pending queue.
      retainQueued(visibleKeys);
      ensure(
        visibleFiles.map((file) => {
          const full = fullFiles.has(file.path);
          return {
            key: stackedDiffKey(file.path, fullFiles),
            fetch: () =>
              review.kind === "selection"
                ? api.selectionDiffFile(path, review.commits, file.path, full, diffWhitespace)
                : review.kind === "range"
                  ? api.diffRangeFile(path, review.base, review.head, file.path, full, diffWhitespace)
                  : api.commitFileDiff(path, review.oid, file.path, full, diffWhitespace),
          };
        }),
      );

      const cachedKeys = Object.keys(diffs);
      const overflow = cachedKeys.length - MAX_CACHED_STACKED_DIFFS;
      if (overflow <= 0) return;
      const toEvict = cachedKeys.filter((key) => !visibleKeys.has(key)).slice(0, overflow);
      if (toEvict.length === 0) return;
      const pathByKey = new Map(
        files.map((file) => [stackedDiffKey(file.path, fullFiles), file.path]),
      );
      setPlaceholderSizes((current) => {
        const next = { ...current };
        // A placeholder is consumed once its diff re-resolves; drop those
        // entries here (the same cadence they are created on) so the map stays
        // bounded by keys currently standing in for an evicted diff.
        for (const key of Object.keys(next)) {
          if (diffs[key] !== undefined) delete next[key];
        }
        for (const key of toEvict) {
          const diff = diffs[key];
          if (!diff) continue;
          // Prefer the virtualizer's measured body height (it includes comment
          // cards and binary previews); estimate only when nothing measured.
          const filePath = pathByKey.get(key);
          const measured = filePath != null ? measureFileBody?.(filePath) : null;
          next[key] = measured ?? estimatedDiffBodySize(diff);
        }
        return next;
      });
      evict(toEvict);
    },
    [
      collapsed,
      diffWhitespace,
      diffs,
      ensure,
      evict,
      files,
      fullFiles,
      pendingNavFile,
      review,
      path,
      retainQueued,
    ],
  );

  // Drop cached diffs and stale offscreen heights whenever the whitespace mode
  // changes; the replay effect immediately below re-requests the visible window.
  const prevWhitespaceRef = useRef(diffWhitespace);
  useEffect(() => {
    if (prevWhitespaceRef.current === diffWhitespace) return;
    prevWhitespaceRef.current = diffWhitespace;
    reset();
    setPlaceholderSizes({});
  }, [diffWhitespace, reset]);

  // The virtualizer only calls back on viewport changes, but a diff can settle
  // long after the scroll that requested it — a late arrival was then held above
  // MAX_CACHED_STACKED_DIFFS until the user happened to scroll again. Replay the
  // last window whenever the cache changes so the cap covers late arrivals too.
  //
  // Terminates: the pass is idempotent once at or under the cap (it returns
  // before evicting), and `ensure` re-requests nothing already cached or queued.
  useEffect(() => {
    const last = lastViewportRef.current;
    if (!last) return;
    requestVisibleFiles(last.visiblePaths, last.measureFileBody);
  }, [diffs, requestVisibleFiles]);

  // Clicking a file in the right-panel changed-files list expands it. The
  // virtual list owns the corresponding scrollToIndex navigation.
  useEffect(() => {
    if (selectedFile?.source !== ChangeSource.Commit) return;
    const target = selectedFile.path;
    if (!files.some((file) => file.path === target)) return;
    setCollapsed((c) => (c[target] ? { ...c, [target]: false } : c));
  }, [selectedFile?.path, selectedFile?.source, files]);

  const toggleFile = useCallback(
    (filePath: string) =>
      setCollapsed((current) => ({ ...current, [filePath]: !current[filePath] })),
    [],
  );
  const showFullDiff = useCallback(
    (filePath: string) => {
      // The capped payload is superseded as soon as the user requests the full
      // version. Do not retain both potentially-large FileDiff objects while
      // the full request uses its distinct cache identity.
      evict([filePath]);
      setFullFiles((current) => new Set(current).add(filePath));
    },
    [evict],
  );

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
      ) : listError ? (
        <div className="min-h-0 flex-1">
          <ErrorState
            title={t("stacked.loadChangesError")}
            message={listError}
            onRetry={() => setListAttempt((n) => n + 1)}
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
          selectedPath={selectedFile?.source === ChangeSource.Commit ? selectedFile.path : null}
          fileSelectionRequestId={fileSelectionRequestId}
          onToggle={toggleFile}
          onShowFull={showFullDiff}
          onVisibleFiles={requestVisibleFiles}
          scrollToIndex={hunkNav.scrollToIndex}
          scrollToKey={hunkNav.scrollToKey}
        />
      )}

      <HandToAgentBar surfaces={[surface]} />
    </main>
  );
}
