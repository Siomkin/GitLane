// Pure model for stepped context expansion in `Changes` mode: computes hidden
// unchanged-line gaps around and between hunks, applies bounded 20-line or
// single-click ("Show all") expansions, and splices read-only context rows into
// unified/split row lists without shifting hunk or line staging indices.

import type { DiffHunk, DiffLine } from "@/lib/api";
import type { RunHeaderRow, SplitDiffRow, SplitRow, UnifiedRow } from "@/features/review/diff-view/model/diffRows";

/** Number of hidden lines revealed per click on large gaps (> SHOW_ALL_THRESHOLD). */
export const EXPAND_STEP = 20;

/** Gaps at or below this size expand completely in a single `Show all` click. */
export const SHOW_ALL_THRESHOLD = 40;

export type ExpandDirection = "all" | "down" | "up";

export interface HunkBounds {
  oldStart: number;
  oldEnd: number;
  newStart: number;
  newEnd: number;
}

export interface ContextGap {
  id: string;
  position: "top" | "between" | "bottom";
  /** Index of the hunk immediately following this gap, or `null` for the bottom gap. */
  beforeHunkIndex: number | null;
  /** 1-based first hidden line number on the old side. */
  oldStart: number;
  /** 1-based first hidden line number on the new side. */
  newStart: number;
  /** Total originally hidden lines in this gap. */
  count: number;
}

export interface GapExpansion {
  /** Lines revealed downward from the top of the gap (below the preceding hunk). */
  fromTop: number;
  /** Lines revealed upward from the bottom of the gap (above the following hunk). */
  fromBottom: number;
}

export interface RemainingGap {
  fromTop: number;
  fromBottom: number;
  remaining: number;
  hiddenOldStart: number;
  hiddenNewStart: number;
}

export type GapActionModel =
  | { kind: "none"; remaining: 0 }
  | { kind: "all"; remaining: number }
  | { kind: "stepped"; remaining: number; step: number; canDown: boolean; canUp: boolean };

export type UnifiedDisplayRow =
  | UnifiedRow
  | RunHeaderRow
  | { kind: "expanded"; line: DiffLine; key: string }
  | {
      kind: "fold";
      gap: ContextGap;
      expansion: GapExpansion | undefined;
      loading: boolean;
      unavailable: boolean;
      key: string;
    };

export type SplitDisplayRow =
  | SplitDiffRow
  | RunHeaderRow
  | { kind: "expanded"; row: SplitRow; key: string }
  | {
      kind: "fold";
      gap: ContextGap;
      expansion: GapExpansion | undefined;
      loading: boolean;
      unavailable: boolean;
      key: string;
    };

const HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Derive 1-based inclusive old/new line bounds for a hunk from its lines (or header fallback). */
export function parseHunkBounds(hunk: DiffHunk): HunkBounds | null {
  let oldStart: number | null = null;
  let oldEnd: number | null = null;
  let newStart: number | null = null;
  let newEnd: number | null = null;
  for (const line of hunk.lines) {
    if (line.oldNo != null) {
      if (oldStart == null) oldStart = line.oldNo;
      oldEnd = line.oldNo;
    }
    if (line.newNo != null) {
      if (newStart == null) newStart = line.newNo;
      newEnd = line.newNo;
    }
  }
  const match = HEADER_RE.exec(hunk.header);
  if (match) {
    const hOldStart = Number(match[1]);
    const hOldCount = match[2] != null ? Number(match[2]) : 1;
    const hNewStart = Number(match[3]);
    const hNewCount = match[4] != null ? Number(match[4]) : 1;
    oldStart ??= hOldStart;
    oldEnd ??= hOldCount > 0 ? hOldStart + hOldCount - 1 : hOldStart;
    newStart ??= hNewStart;
    newEnd ??= hNewCount > 0 ? hNewStart + hNewCount - 1 : hNewStart;
  }
  if (oldStart == null || oldEnd == null || newStart == null || newEnd == null) return null;
  return { oldStart, oldEnd, newStart, newEnd };
}

/** Compute hidden unchanged-line gaps before hunk 0, between consecutive hunks,
 * and (when `totalNewLines` is known and `allowTrailing` is true) after the final hunk. */
export function computeGaps(
  hunks: readonly DiffHunk[],
  totalNewLines?: number | null,
  options?: { allowTrailing?: boolean },
): ContextGap[] {
  if (hunks.length === 0) return [];
  const allowTrailing = options?.allowTrailing ?? true;
  const bounds = hunks.map(parseHunkBounds);
  const gaps: ContextGap[] = [];

  const first = bounds[0];
  if (first && first.oldStart > 1 && first.newStart > 1) {
    const count = Math.min(first.oldStart, first.newStart) - 1;
    if (count > 0) {
      gaps.push({
        id: "top",
        position: "top",
        beforeHunkIndex: 0,
        oldStart: first.oldStart - count,
        newStart: first.newStart - count,
        count,
      });
    }
  }

  for (let h = 1; h < hunks.length; h++) {
    const prev = bounds[h - 1];
    const curr = bounds[h];
    if (!prev || !curr) continue;
    const oldGapStart = prev.oldEnd + 1;
    const newGapStart = prev.newEnd + 1;
    const oldGap = curr.oldStart - oldGapStart;
    const newGap = curr.newStart - newGapStart;
    const count = Math.min(oldGap, newGap);
    if (count > 0) {
      gaps.push({
        id: `between:${h}`,
        position: "between",
        beforeHunkIndex: h,
        oldStart: oldGapStart,
        newStart: newGapStart,
        count,
      });
    }
  }

  const last = bounds[bounds.length - 1];
  if (allowTrailing && last && totalNewLines != null && totalNewLines > last.newEnd) {
    const count = totalNewLines - last.newEnd;
    gaps.push({
      id: "bottom",
      position: "bottom",
      beforeHunkIndex: null,
      oldStart: last.oldEnd + 1,
      newStart: last.newEnd + 1,
      count,
    });
  }

  return gaps;
}

/** Clamp an expansion state against a gap and compute its remaining hidden span. */
export function remainingGap(gap: ContextGap, exp?: GapExpansion): RemainingGap {
  const fromTop = Math.min(Math.max(0, exp?.fromTop ?? 0), gap.count);
  const fromBottom = Math.min(Math.max(0, exp?.fromBottom ?? 0), gap.count - fromTop);
  const remaining = Math.max(0, gap.count - fromTop - fromBottom);
  return {
    fromTop,
    fromBottom,
    remaining,
    hiddenOldStart: gap.oldStart + fromTop,
    hiddenNewStart: gap.newStart + fromTop,
  };
}

/** Advance a gap's expansion by `all`, `down` (below previous hunk), or `up` (above next hunk). */
export function expandGap(
  gap: ContextGap,
  current: GapExpansion | undefined,
  direction: ExpandDirection,
  step = EXPAND_STEP,
): GapExpansion {
  const { fromTop, fromBottom, remaining } = remainingGap(gap, current);
  if (remaining === 0) return { fromTop, fromBottom };
  if (direction === "all" || remaining <= step) {
    return { fromTop: gap.count - fromBottom, fromBottom };
  }
  if (direction === "down") {
    return { fromTop: fromTop + step, fromBottom };
  }
  return { fromTop, fromBottom: fromBottom + step };
}

/** Decide which expansion controls to show for a gap's remaining hidden lines. */
export function gapActions(gap: ContextGap, exp?: GapExpansion): GapActionModel {
  const { remaining } = remainingGap(gap, exp);
  if (remaining === 0) return { kind: "none", remaining: 0 };
  if (remaining <= SHOW_ALL_THRESHOLD) {
    return { kind: "all", remaining };
  }
  return {
    kind: "stepped",
    remaining,
    step: EXPAND_STEP,
    canDown: gap.position !== "top",
    canUp: gap.position !== "bottom",
  };
}

/** Materialize the revealed read-only context lines for a gap from the file's lines. */
export function sliceExpandedLines(
  gap: ContextGap,
  exp: GapExpansion | undefined,
  fileLines: readonly string[] | null,
): { topLines: DiffLine[]; bottomLines: DiffLine[] } {
  if (!fileLines) return { topLines: [], bottomLines: [] };
  const { fromTop, fromBottom } = remainingGap(gap, exp);
  const topLines: DiffLine[] = [];
  for (let i = 0; i < fromTop; i++) {
    const newNo = gap.newStart + i;
    topLines.push({
      kind: "ctx",
      oldNo: gap.oldStart + i,
      newNo,
      content: fileLines[newNo - 1] ?? "",
    });
  }
  const bottomLines: DiffLine[] = [];
  const bottomOffset = gap.count - fromBottom;
  for (let i = 0; i < fromBottom; i++) {
    const idx = bottomOffset + i;
    const newNo = gap.newStart + idx;
    bottomLines.push({
      kind: "ctx",
      oldNo: gap.oldStart + idx,
      newNo,
      content: fileLines[newNo - 1] ?? "",
    });
  }
  return { topLines, bottomLines };
}

/** Splice fold bars and revealed context lines into a flattened unified row list
 * without modifying any original row's `hunkIndex`, `lineIndex`, or `seq`. */
export function spliceUnifiedContextRows(
  rows: readonly UnifiedRow[],
  gaps: readonly ContextGap[],
  expansions: Readonly<Record<string, GapExpansion>>,
  fileLines: readonly string[] | null,
  loadingGapId: string | null,
  unavailable = false,
): UnifiedDisplayRow[] {
  if (gaps.length === 0) return [...rows];
  const byBeforeHunk = new Map<number, ContextGap>();
  let bottomGap: ContextGap | null = null;
  for (const gap of gaps) {
    if (gap.beforeHunkIndex != null) byBeforeHunk.set(gap.beforeHunkIndex, gap);
    else bottomGap = gap;
  }

  const out: UnifiedDisplayRow[] = [];
  const emitGap = (gap: ContextGap) => {
    const exp = expansions[gap.id];
    const { topLines, bottomLines } = sliceExpandedLines(gap, exp, fileLines);
    const { remaining } = remainingGap(gap, exp);
    for (const line of topLines) {
      out.push({ kind: "expanded", line, key: `exp:${gap.id}:t:${line.newNo}` });
    }
    if (remaining > 0) {
      out.push({
        kind: "fold",
        gap,
        expansion: exp,
        loading: loadingGapId === gap.id,
        unavailable,
        key: `fold:${gap.id}`,
      });
    }
    for (const line of bottomLines) {
      out.push({ kind: "expanded", line, key: `exp:${gap.id}:b:${line.newNo}` });
    }
  };

  for (const row of rows) {
    if (row.kind === "header") {
      const gap = byBeforeHunk.get(row.hunkIndex);
      if (gap) emitGap(gap);
    }
    out.push(row);
  }
  if (bottomGap) emitGap(bottomGap);
  return out;
}

/** Splice fold bars and revealed context lines into a flattened split row list
 * without modifying any original row's `hunkIndex`, `leftSeq`, or `rightSeq`. */
export function spliceSplitContextRows(
  rows: readonly SplitDiffRow[],
  gaps: readonly ContextGap[],
  expansions: Readonly<Record<string, GapExpansion>>,
  fileLines: readonly string[] | null,
  loadingGapId: string | null,
  unavailable = false,
): SplitDisplayRow[] {
  if (gaps.length === 0) return [...rows];
  const byBeforeHunk = new Map<number, ContextGap>();
  let bottomGap: ContextGap | null = null;
  for (const gap of gaps) {
    if (gap.beforeHunkIndex != null) byBeforeHunk.set(gap.beforeHunkIndex, gap);
    else bottomGap = gap;
  }

  const out: SplitDisplayRow[] = [];
  const toExpandedRow = (line: DiffLine): SplitRow => {
    const cell = { line, lineIndex: -1 };
    return { left: cell, right: cell };
  };
  const emitGap = (gap: ContextGap) => {
    const exp = expansions[gap.id];
    const { topLines, bottomLines } = sliceExpandedLines(gap, exp, fileLines);
    const { remaining } = remainingGap(gap, exp);
    for (const line of topLines) {
      out.push({ kind: "expanded", row: toExpandedRow(line), key: `exp:${gap.id}:t:${line.newNo}` });
    }
    if (remaining > 0) {
      out.push({
        kind: "fold",
        gap,
        expansion: exp,
        loading: loadingGapId === gap.id,
        unavailable,
        key: `fold:${gap.id}`,
      });
    }
    for (const line of bottomLines) {
      out.push({ kind: "expanded", row: toExpandedRow(line), key: `exp:${gap.id}:b:${line.newNo}` });
    }
  };

  for (const row of rows) {
    if (row.kind === "header") {
      const gap = byBeforeHunk.get(row.hunkIndex);
      if (gap) emitGap(gap);
    }
    out.push(row);
  }
  if (bottomGap) emitGap(bottomGap);
  return out;
}
