import { useEffect } from "react";
import type { FileChange } from "@/lib/api";
import { useRepo } from "@/store/repo";

const EMPTY_FILES: FileChange[] = [];

export interface RangeFilesView {
  files: FileChange[];
  spanned: number | null;
  loading: boolean;
  error: string | null;
}

const IDLE_VIEW: RangeFilesView = {
  files: EMPTY_FILES,
  spanned: null,
  loading: false,
  error: null,
};

const LOADING_VIEW: RangeFilesView = {
  files: EMPTY_FILES,
  spanned: null,
  loading: true,
  error: null,
};

/** Selects the store's `rangeFiles` state for `(repoPath, base, head)` and
 * initiates a `fetchRangeFiles` read on mount or endpoint change when no
 * healthy matching entry exists. Reading `error` inside the effect (rather than
 * depending on it) retries transient failures on remount/reselection without
 * looping on error updates. */
export function useRangeFiles(base: string | null, head: string | null): RangeFilesView {
  const repoPath = useRepo((s) => s.summary?.path ?? null);
  const rangeFiles = useRepo((s) => s.rangeFiles);
  const fetchRangeFiles = useRepo((s) => s.fetchRangeFiles);

  const matches =
    !!repoPath &&
    !!base &&
    !!head &&
    !!rangeFiles &&
    rangeFiles.repoPath === repoPath &&
    rangeFiles.base === base &&
    rangeFiles.head === head;

  useEffect(() => {
    if (!repoPath || !base || !head) return;
    const cur = useRepo.getState().rangeFiles;
    const healthyMatch =
      !!cur &&
      cur.repoPath === repoPath &&
      cur.base === base &&
      cur.head === head &&
      cur.error === null;
    if (healthyMatch) return;
    void fetchRangeFiles(base, head);
  }, [fetchRangeFiles, repoPath, base, head]);

  if (!repoPath || !base || !head) return IDLE_VIEW;
  if (!matches) return LOADING_VIEW;
  return rangeFiles;
}
