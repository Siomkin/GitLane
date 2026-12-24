// The changed files of a stacked review and which of them are collapsed. One
// hook because both land in the same commit: a lockfile shown open for even one
// render would be fetched.

import { useCallback, useEffect, useState } from "react";
import type { FileChange } from "@/lib/api";
import type { StackedReviewRoute } from "@/store/ui";
import { fetchStackedFiles } from "./stackedReviewSource";

/** Changed-line count above which a file starts collapsed, so a lockfile-sized
 * diff doesn't mount thousands of rows (or get fetched) until asked for. */
const LARGE_DIFF_LINES = 500;

/** Lockfiles / generated artifacts: large, rarely the point of a review, so they
 * start collapsed regardless of size. */
const GENERATED_FILE =
  /(^|\/)(bun\.lock|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|composer\.lock|go\.sum|Gemfile\.lock|poetry\.lock)$|\.min\.(js|css)$|\.map$/i;

function startsCollapsed(file: FileChange): boolean {
  return file.add + file.del > LARGE_DIFF_LINES || GENERATED_FILE.test(file.path);
}

export function useStackedFiles(
  review: StackedReviewRoute | null,
  repoPath: string | null,
  /** The file open in the right panel; selecting one expands its section. */
  selectedPath: string | null,
) {
  const [files, setFiles] = useState<FileChange[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed read, shown with Retry rather than as "No changes.".
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!review || !repoPath) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const list = await fetchStackedFiles(repoPath, review);
        if (!cancelled) {
          setFiles(list);
          setCollapsed(
            Object.fromEntries(list.filter(startsCollapsed).map((f) => [f.path, true])),
          );
        }
      } catch (e) {
        if (!cancelled) {
          setFiles([]);
          setCollapsed({});
          setError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [review, repoPath, attempt]);

  // The virtual list owns the scroll that goes with this.
  useEffect(() => {
    if (selectedPath == null || !files.some((file) => file.path === selectedPath)) return;
    setCollapsed((c) => (c[selectedPath] ? { ...c, [selectedPath]: false } : c));
  }, [selectedPath, files]);

  const toggle = useCallback(
    (filePath: string) =>
      setCollapsed((current) => ({ ...current, [filePath]: !current[filePath] })),
    [],
  );
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { files, collapsed, loading, error, attempt, toggle, retry };
}
