// Pure navigation model for StackedReview, where offscreen files may be
// unloaded ("loading") or evicted ("placeholder") and row indices shift as
// diffs arrive or sections collapse.

import { stepHunkIndex } from "@/features/review/diff-hunk-nav";
import type { StackedReviewModel } from "@/features/review/stacked-review/stackedReviewRows";

export const StackedStopKind = {
  Hunk: "hunk",
  Unloaded: "unloaded",
} as const;

export type StackedStopKind = (typeof StackedStopKind)[keyof typeof StackedStopKind];

export interface StackedNavStop {
  kind: StackedStopKind;
  key: string;
  filePath: string;
  rowIndex: number;
}

export interface PendingFileJump {
  filePath: string;
  direction: 1 | -1;
  visitedFiles: readonly string[];
  queuedSteps: readonly (1 | -1)[];
}

/** Ordered navigation stops in a stacked review: every loaded hunk row plus one
 * stop per unloaded/evicted file (pointing at its header so scrolling there
 * brings it into the viewport and triggers lazy loading). */
export function stackedNavStops(model: StackedReviewModel): StackedNavStop[] {
  const stops: StackedNavStop[] = [];
  model.rows.forEach((row, rowIndex) => {
    if (row.kind === "hunk") {
      stops.push({
        kind: StackedStopKind.Hunk,
        key: row.key,
        filePath: row.file.path,
        rowIndex,
      });
    } else if (row.kind === "loading" || row.kind === "placeholder") {
      stops.push({
        kind: StackedStopKind.Unloaded,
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
      (s) => s.kind === StackedStopKind.Unloaded && s.filePath === activeFilePath,
    );
    if (evicted >= 0) return evicted;
  }
  return null;
}

/** Step forward or backward across loaded hunks and unloaded file placeholders.
 * When `anchorHeaderRowIndex` is set (after a sidebar file selection) and no
 * active stop is selected yet, stepping forward lands on the first stop at or
 * after that file's header and stepping backward lands on the stop before it. */
export function stepStackedStop(
  stops: readonly StackedNavStop[],
  activeKey: string | null,
  activeFilePath: string | null,
  direction: 1 | -1,
  anchorHeaderRowIndex?: number,
): StackedNavStop | null {
  if (stops.length === 0) return null;
  const current = findCurrentStopIndex(stops, activeKey, activeFilePath);
  if (current == null && anchorHeaderRowIndex != null) {
    if (direction === 1) {
      return stops.find((s) => s.rowIndex >= anchorHeaderRowIndex) ?? stops[0];
    }
    for (let i = stops.length - 1; i >= 0; i -= 1) {
      if (stops[i].rowIndex < anchorHeaderRowIndex) return stops[i];
    }
    return stops[stops.length - 1];
  }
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

/** Resolve a pending unloaded-file jump once that file has settled, then replay
 * any steps queued while the fetch was in flight. */
export function resolveSettledPending(
  stops: readonly StackedNavStop[],
  pending: PendingFileJump,
  headerRowIndex: number | undefined,
): { target: StackedNavStop | null; nextPending: PendingFileJump | null } {
  const fileHunks = stops.filter(
    (s) => s.kind === StackedStopKind.Hunk && s.filePath === pending.filePath,
  );

  let active: StackedNavStop | null;
  if (fileHunks.length > 0) {
    active =
      pending.direction === 1 ? fileHunks[0] : fileHunks[fileHunks.length - 1];
  } else {
    const next = nextStopAfterSettledEmpty(stops, headerRowIndex, pending.direction);
    if (
      !next ||
      (next.kind === StackedStopKind.Unloaded && pending.visitedFiles.includes(next.filePath))
    ) {
      return { target: null, nextPending: null };
    }
    if (next.kind === StackedStopKind.Unloaded) {
      return {
        target: next,
        nextPending: {
          ...pending,
          filePath: next.filePath,
          visitedFiles: [...pending.visitedFiles, next.filePath],
        },
      };
    }
    active = next;
  }

  for (let i = 0; i < pending.queuedSteps.length; i += 1) {
    const dir = pending.queuedSteps[i];
    const next = stepStackedStop(stops, active.key, active.filePath, dir);
    if (!next) break;
    active = next;
    if (active.kind === StackedStopKind.Unloaded) {
      return {
        target: active,
        nextPending: {
          filePath: active.filePath,
          direction: dir,
          visitedFiles: [active.filePath],
          queuedSteps: pending.queuedSteps.slice(i + 1),
        },
      };
    }
  }

  return { target: active, nextPending: null };
}
