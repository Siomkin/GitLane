// What a stacked review reads for each kind (a commit or stash, a base..head
// range, or a multi-commit selection). The file list, the per-file diffs and the
// notes key live side by side so they cannot point at different diffs.

// eslint-disable-next-line no-restricted-imports -- local read-only multi-file review fetch, disposable probe (architecture-rules-react.md §1)
import { api, type DiffWhitespace, type FileChange, type FileDiff } from "@/lib/api";
import { commitSurface, rangeSurface, selectionSurface } from "@/features/review/reviewSurface";
import type { StackedReviewRoute } from "@/store/ui";

/** The notes key, built by the shared constructors in reviewSurface.ts so the
 * same pick made in the single-file review joins the identical surface. Unlike
 * there, a selection here never carries a `:working:` arm (a WIP selection
 * routes to the compare surface instead). */
export function stackedReviewSurface(review: StackedReviewRoute | null): string {
  if (review?.kind === "selection") return selectionSurface(review.commits);
  if (review?.kind === "range") return rangeSurface(review.base, review.head);
  return commitSurface(review?.oid);
}

export function fetchStackedFiles(repoPath: string, review: StackedReviewRoute): Promise<FileChange[]> {
  if (review.kind === "selection") return api.selectionDiff(repoPath, review.commits);
  if (review.kind === "range") return api.diffRange(repoPath, review.base, review.head);
  return api.commitFiles(repoPath, review.oid);
}

export function fetchStackedFileDiff(
  repoPath: string,
  review: StackedReviewRoute,
  file: string,
  full: boolean,
  whitespace: DiffWhitespace,
): Promise<FileDiff> {
  if (review.kind === "selection") return api.selectionDiffFile(repoPath, review.commits, file, full, whitespace);
  if (review.kind === "range") {
    return api.diffRangeFile(repoPath, review.base, review.head, file, full, whitespace);
  }
  return api.commitFileDiff(repoPath, review.oid, file, full, whitespace);
}
