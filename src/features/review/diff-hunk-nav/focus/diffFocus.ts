import type { SplitDisplayRow, UnifiedDisplayRow } from "@/features/review/context-expand/contextExpand";
import type { HunkFocusTarget } from "@/features/review/diff-hunk-nav/navigation/hunkNavModel";

/** Row index to scroll to for a focus target in a unified diff body. A missing
 * `lineIndex` means the hunk's header row, falling back to its first line when
 * headers are hidden (whole-file mode). */
export function findUnifiedFocusRow(
  rows: readonly UnifiedDisplayRow[],
  focus: HunkFocusTarget,
): number {
  if (focus.lineIndex == null) {
    const header = rows.findIndex(
      (r) => r.kind === "header" && r.hunkIndex === focus.hunkIndex,
    );
    if (header >= 0) return header;
    return rows.findIndex((r) => r.kind === "line" && r.hunkIndex === focus.hunkIndex);
  }
  return rows.findIndex(
    (r) => r.kind === "line" && r.hunkIndex === focus.hunkIndex && r.lineIndex === focus.lineIndex,
  );
}

/** Row index to scroll to for a focus target in a split diff body. */
export function findSplitFocusRow(
  rows: readonly SplitDisplayRow[],
  focus: HunkFocusTarget,
): number {
  if (focus.lineIndex == null) {
    const header = rows.findIndex(
      (r) => r.kind === "header" && r.hunkIndex === focus.hunkIndex,
    );
    if (header >= 0) return header;
    return rows.findIndex((r) => r.kind === "row" && r.hunkIndex === focus.hunkIndex);
  }
  return rows.findIndex(
    (r) =>
      r.kind === "row" &&
      r.hunkIndex === focus.hunkIndex &&
      (r.row.left?.lineIndex === focus.lineIndex || r.row.right?.lineIndex === focus.lineIndex),
  );
}
