// The per-file diff cache of a stacked review: loads the files in view, keeps at
// most MAX_CACHED_STACKED_DIFFS, and remembers the height of what it dropped.

import { useCallback, useEffect, useRef, useState } from "react";
import type { DiffWhitespace, FileChange } from "@/lib/api";
import { useLazyDiffs } from "@/hooks/useLazyDiffs";
import { estimatedDiffBodySize, stackedDiffKey } from "@/features/review/stacked-review/stackedReviewRows";
import type { StackedReviewRoute } from "@/store/ui";
import { fetchStackedFileDiff } from "./stackedReviewSource";

/** Loaded file bodies retained while scrolling. Offscreen overflow entries are
 * replaced by numeric height placeholders and re-fetched on revisit. */
export const MAX_CACHED_STACKED_DIFFS = 24;

export type MeasureFileBody = (filePath: string) => number | null;

export function useStackedDiffs({
  review,
  repoPath,
  attempt,
  files,
  collapsed,
  whitespace,
}: {
  review: StackedReviewRoute | null;
  repoPath: string | null;
  /** Bumped when the file list is retried; the cache starts over with it. */
  attempt: number;
  files: FileChange[];
  collapsed: Readonly<Record<string, boolean>>;
  whitespace: DiffWhitespace;
}) {
  // Keyed by path, which is *not* content-stable across commits, so every review
  // change resets the cache and invalidates its in-flight fetches.
  const { diffs, ensure, retainQueued, evict, reset } = useLazyDiffs();
  // Files the reviewer chose to see in full after the backend truncated a large
  // diff. Their fetch re-keys (`path:full`) so the cache holds a distinct entry.
  const [fullFiles, setFullFiles] = useState<Set<string>>(new Set());
  const [placeholderSizes, setPlaceholderSizes] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!review || !repoPath) return;
    reset();
    setFullFiles(new Set());
    setPlaceholderSizes({});
  }, [review, repoPath, attempt, reset]);

  // Drop cached diffs and stale offscreen heights whenever the whitespace mode
  // changes; `useVisibleFileRequests` then re-requests the visible window.
  const prevWhitespaceRef = useRef(whitespace);
  useEffect(() => {
    if (prevWhitespaceRef.current === whitespace) return;
    prevWhitespaceRef.current = whitespace;
    reset();
    setPlaceholderSizes({});
  }, [whitespace, reset]);

  /** Load the named files, in the order given, and evict overflow outside them.
   * Idempotent once at or under the cap. */
  const loadFiles = useCallback(
    (requestedPaths: string[], measureFileBody?: MeasureFileBody) => {
      if (!repoPath || !review) return;
      // Keep the requested order — the FIFO fetch queue then loads sections in
      // the order they're read. In Tree mode that order differs from the backend
      // `files` order, so map through it rather than `files.filter`, which would
      // re-impose the backend order.
      const byPath = new Map(files.map((file) => [file.path, file]));
      const wanted = requestedPaths
        .map((filePath) => byPath.get(filePath))
        .filter((file): file is FileChange => !!file && !collapsed[file.path]);
      const wantedKeys = new Set(wanted.map((file) => stackedDiffKey(file.path, fullFiles)));
      // Requests that have not started are cheap to discard. Keep active IPC
      // work capacity-bound, but do not let an old viewport stay ahead of the
      // user's current viewport in the pending queue.
      retainQueued(wantedKeys);
      ensure(
        wanted.map((file) => ({
          key: stackedDiffKey(file.path, fullFiles),
          fetch: () =>
            fetchStackedFileDiff(repoPath, review, file.path, fullFiles.has(file.path), whitespace),
        })),
      );

      const cachedKeys = Object.keys(diffs);
      const overflow = cachedKeys.length - MAX_CACHED_STACKED_DIFFS;
      if (overflow <= 0) return;
      const toEvict = cachedKeys.filter((key) => !wantedKeys.has(key)).slice(0, overflow);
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
    [collapsed, whitespace, diffs, ensure, evict, files, fullFiles, review, repoPath, retainQueued],
  );

  const showFull = useCallback(
    (filePath: string) => {
      // The capped payload is superseded as soon as the user requests the full
      // version. Do not retain both potentially-large FileDiff objects while
      // the full request uses its distinct cache identity.
      evict([filePath]);
      setFullFiles((current) => new Set(current).add(filePath));
    },
    [evict],
  );

  return { diffs, fullFiles, placeholderSizes, loadFiles, showFull };
}
