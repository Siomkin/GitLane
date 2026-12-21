import type { FileChange, WorkingChanges } from "@/lib/api";
import { COMMIT_DIFF_ROUTE, type CommitDiffRoute } from "@/store/selection";

export interface RailDiffStats {
  add: number;
  del: number;
  truncated: boolean;
}

export interface RailIdentity {
  label: string;
  isStash: boolean;
}

/** Distinct dirty paths across staged, unstaged, and conflicted lists — matches
 * `WorkingInspector`'s count semantics so the rail badge agrees with the header. */
export function countWorkingPaths(changes: WorkingChanges): number {
  const paths = new Set<string>();
  for (const file of changes.staged) paths.add(file.path);
  for (const file of changes.unstaged) paths.add(file.path);
  for (const file of changes.conflicted ?? []) paths.add(file.path);
  return paths.size;
}

/** Sums text line additions/deletions across non-binary files. Returns `null`
 * when both sums are zero (empty or binary-only) so the rail omits `+0 / -0`. */
export function summarizeRailDiffStats(files: FileChange[]): RailDiffStats | null {
  let add = 0;
  let del = 0;
  let truncated = false;
  for (const file of files) {
    if (file.binary) continue;
    add += file.add;
    del += file.del;
    if (file.lineCountTruncated) truncated = true;
  }
  if (add === 0 && del === 0) return null;
  return { add, del, truncated };
}

/** Compact identity badge for the bottom of the 44px utility rail. */
export function deriveRailIdentity(input: {
  routeKind: CommitDiffRoute["kind"];
  selectedShortId?: string;
  stashIndex?: number;
  selectedCommitCount: number;
}): RailIdentity | null {
  switch (input.routeKind) {
    case COMMIT_DIFF_ROUTE.Range:
      return { label: "2..", isStash: false };
    case COMMIT_DIFF_ROUTE.Selection:
    case COMMIT_DIFF_ROUTE.WorkingUnion:
      return { label: `${Math.max(2, input.selectedCommitCount)}×`, isStash: false };
    case COMMIT_DIFF_ROUTE.Commit:
      if (input.selectedShortId) {
        return { label: input.selectedShortId.slice(0, 4), isStash: false };
      }
      if (input.stashIndex !== undefined) {
        return { label: `S#${input.stashIndex}`, isStash: true };
      }
      return null;
    case COMMIT_DIFF_ROUTE.Working:
      return null;
  }
}
