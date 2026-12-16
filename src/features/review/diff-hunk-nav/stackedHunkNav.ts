// Pure navigation model for StackedReview, where offscreen files may be
// unloaded ("loading") or evicted ("placeholder") and row indices shift as
// diffs arrive or sections collapse.

import type { StackedReviewModel } from "@/features/review/stackedReviewRows";
import { stepHunkIndex } from "./hunkNavModel";

export interface StackedNavStop {
  kind: "hunk" | "unloaded";
  key: string;
  filePath: string;
  rowIndex: number;
}

/** Ordered navigation stops in a stacked review: every loaded hunk row plus one
 * stop per unloaded/evicted file (pointing at its header so scrolling there
 * brings it into the viewport and triggers lazy loading). */
export function stackedNavStops(model: StackedReviewModel): StackedNavStop[] {
  const stops: StackedNavStop[] = [];
  model.rows.forEach((row, rowIndex) => {
    if (row.kind === "hunk") {
      stops.push({ kind: "hunk", key: row.key, filePath: row.file.path, rowIndex });
    } else if (row.kind === "loading" || row.kind === "placeholder") {
      stops.push({
        kind: "unloaded",
        key: `unloaded:${row.file.path}`,
        filePath: row.file.path,
        rowIndex: model.headerIndexByPath.get(row.file.path) ?? rowIndex,
      });
    }
  });
  return stops;
}

/** Locate the active stop by stable row key, falling back to an unloaded stop
 * for the same file if it was evicted while offscreen. */
export function findCurrentStopIndex(
  stops: readonly StackedNavStop[],
  activeKey: string | null,
  activeFilePath: string | null,
): number | null {
  if (activeKey != null) {
    const exact = stops.findIndex((s) => s.key === activeKey);
    if (exact >= 0) return exact;
  }
  if (activeFilePath != null) {
    const evicted = stops.findIndex(
      (s) => s.kind === "unloaded" && s.filePath === activeFilePath,
    );
    if (evicted >= 0) return evicted;
  }
  return null;
}

/** Step forward or backward across loaded hunks and unloaded file placeholders. */
export function stepStackedStop(
  stops: readonly StackedNavStop[],
  activeKey: string | null,
  activeFilePath: string | null,
  direction: 1 | -1,
): StackedNavStop | null {
  const current = findCurrentStopIndex(stops, activeKey, activeFilePath);
  const nextIndex = stepHunkIndex(stops.length, current, direction);
  return nextIndex == null ? null : (stops[nextIndex] ?? null);
}

/** After an unloaded file settles with zero hunks (e.g. binary or whitespace-only),
 * pick the next stop in `direction` relative to that file's header row. */
export function nextStopAfterSettledEmpty(
  stops: readonly StackedNavStop[],
  headerRowIndex: number | undefined,
  direction: 1 | -1,
): StackedNavStop | null {
  if (stops.length === 0) return null;
  if (headerRowIndex == null) {
    return direction === 1 ? stops[0] : stops[stops.length - 1];
  }
  if (direction === 1) {
    return stops.find((s) => s.rowIndex > headerRowIndex) ?? stops[0];
  }
  for (let i = stops.length - 1; i >= 0; i -= 1) {
    if (stops[i].rowIndex < headerRowIndex) return stops[i];
  }
  return stops[stops.length - 1];
}
