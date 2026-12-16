// Pure view-model helpers for stepping between diff hunks. Single-file views
// pass their own hunk count; multi-file views flatten the row model to hunk
// header indices and step through the flattened list in file order.

/** Where a diff body should scroll: a hunk start (no `lineIndex`) or a specific
 * line, tagged with a request id so repeating the same target re-centers. */
export interface HunkFocusTarget {
  hunkIndex: number;
  lineIndex?: number;
  requestId?: number;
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

/** Logical identity of a focus request so row-index shifts (context expansion,
 * diff loading) do not re-center, while repeated navigation still does. */
export function focusScrollKey(focus: HunkFocusTarget | null | undefined): string | null {
  return focus
    ? `${focus.hunkIndex}:${focus.lineIndex ?? "h"}:${focus.requestId ?? 0}`
    : null;
}
