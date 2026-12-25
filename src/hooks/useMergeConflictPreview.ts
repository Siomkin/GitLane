import { useEffect, useState } from "react";
// eslint-disable-next-line no-restricted-imports -- disposable read-only merge dry run shared by the drop menu and the PR header (architecture-rules-react.md §1)
import { api, type MergeConflictPreview } from "@/lib/api";

/** Dry-run a merge of `theirs` into `ours`, both commit oids. Null while there
 * is nothing to say: an input is missing, the read is running, or it failed. A
 * changed input drops the previous answer in the same render, so a preview is
 * never shown against another pair. */
export function useMergeConflictPreview(
  repoPath: string | null,
  ours: string | null,
  theirs: string | null,
): MergeConflictPreview | null {
  const key = repoPath && ours && theirs ? `${repoPath}\n${ours}\n${theirs}` : null;
  const [result, setResult] = useState<{ key: string; preview: MergeConflictPreview } | null>(null);

  useEffect(() => {
    if (!key || !repoPath || !ours || !theirs) return;
    let alive = true;
    api
      .previewMergeConflicts(repoPath, ours, theirs)
      .then((preview) => {
        if (alive) setResult({ key, preview });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [key, repoPath, ours, theirs]);

  return key !== null && result?.key === key ? result.preview : null;
}
