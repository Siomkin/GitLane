// Pure view-model helpers for stepping between diff hunks. Single-file views
// pass their own hunk count (or changed-line runs in whole-file mode);
// multi-file views flatten the row model to hunk header indices and step
// through the flattened list in file order.

import type { FileDiff } from "@/lib/api";

/** Where a diff body should scroll: a hunk start (no `lineIndex`) or a specific
 * line, tagged with a request id so repeating the same target re-centers. */
export interface HunkFocusTarget {
  hunkIndex: number;
  lineIndex?: number;
  requestId?: number;
}

/** Ordered focus targets for a single file diff. In normal hunk mode each hunk
 * is one target (landing on its header); in whole-file mode the entire file is
 * a single hunk, so each contiguous changed-line run becomes a target. */
export function diffNavigationTargets(
  diff: Pick<FileDiff, "binary" | "hunks" | "wholeFile"> | null | undefined,
): HunkFocusTarget[] {
  if (!diff || diff.binary || diff.hunks.length === 0) return [];
  if (!diff.wholeFile) {
    return diff.hunks.map((_, hunkIndex) => ({ hunkIndex }));
  }
  const targets: HunkFocusTarget[] = [];
  diff.hunks.forEach((hunk, hunkIndex) => {
    let inChange = false;
    hunk.lines.forEach((line, lineIndex) => {
      const changed = line.kind === "add" || line.kind === "del";
      if (changed && !inChange) {
        targets.push({ hunkIndex, lineIndex });
      }
      inChange = changed;
    });
  });
  return targets;
}

/** Resolve the active target from a precomputed list, attaching `requestId` so
 * repeating the same target (e.g. a single-target diff) still re-centers. */
export function resolveFocusTarget(
  targets: readonly HunkFocusTarget[],
  index: number | null,
  requestId: number | null | undefined,
): HunkFocusTarget | null {
  if (index == null) return null;
  const target = targets[index];
  if (!target) return null;
  return requestId == null ? target : { ...target, requestId };
}

/** Next hunk index after stepping from `current`, wrapping at both ends. */
export function stepHunkIndex(
  count: number,
  current: number | null,
  step: 1 | -1,
): number | null {
  if (count <= 0) return null;
  if (current == null || current < 0 || current >= count) return step === 1 ? 0 : count - 1;
  return (current + step + count) % count;
}

/** Virtual-row indices of hunk headers in a flattened multi-file diff model. */
export function hunkRowIndices(rows: readonly { kind: string }[]): number[] {
  const indices: number[] = [];
  rows.forEach((row, index) => {
    if (row.kind === "hunk") indices.push(index);
  });
  return indices;
}

/** Logical identity of a focus request so row- and line-index shifts (context
 * expansion, a background refresh) do not re-center, while repeated navigation
 * still does. `requestId` only grows within a view, so it is enough on its own. */
export function focusScrollKey(focus: HunkFocusTarget | null | undefined): string | null {
  if (!focus) return null;
  return focus.requestId != null
    ? `${focus.requestId}`
    : `${focus.hunkIndex}:${focus.lineIndex ?? "h"}`;
}
