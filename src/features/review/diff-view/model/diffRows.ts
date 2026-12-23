// Pure flattening of a file's hunks into a single positional row list, so the
// diff bodies can be windowed (one virtual row per header/line) instead of
// mounting every line. Kept free of React/DOM so the row math is unit-testable.

import type { DiffHunk, DiffLine, FileStatus } from "@/lib/api";
import { i18n } from "@/lib/i18n";

/** Why a file's text diff carries no hunks at all. When the backend confirms an
 * active whitespace filter suppressed actual content changes (`whitespaceOnly`),
 * explain that explicitly; otherwise a pure rename is a move without content
 * changes, and anything else changed only metadata (such as file mode). */
export const emptyDiffNotice = (status: FileStatus, whitespaceOnly = false): string => {
  if (whitespaceOnly) return i18n.t("review:diff.whitespaceOnlyHidden");
  if (status === "R") return i18n.t("review:diff.renamedUnchanged");
  return i18n.t("review:diff.noContentChanges");
};

/** One side of a split-view row, preserving the original hunk line index so
 * line-level write actions can address the backend diff state precisely. */
export type SplitCell = { line: DiffLine; lineIndex: number };

/** A split-view row: a deletion on the left paired with its addition on the
 * right (either side may be absent for a pure add/del). */
export type SplitRow = { left: SplitCell | null; right: SplitCell | null };

/** One flattened row of a unified diff: a hunk header or a single line. Header
 * rows carry the hunk's added/removed counts (for the header label); line rows
 * carry a file-global `seq` for comment range addressing. */
export type UnifiedRow =
  | { kind: "header"; header: string; hunkIndex: number; add: number; del: number; key: string }
  | { kind: "line"; line: DiffLine; hunkIndex: number; lineIndex: number; seq: number; key: string };

/** One flattened row of a split diff: a hunk header or a left/right pair. Each
 * half carries its own column seq (`leftSeq` for a deletion, `rightSeq` for an
 * addition/context), so the two sides are commented independently; a seq is null
 * when that half isn't commentable on this row. */
export type SplitDiffRow =
  | { kind: "header"; header: string; hunkIndex: number; add: number; del: number; key: string }
  | {
      kind: "row";
      row: SplitRow;
      hunkIndex: number;
      leftSeq: number | null;
      rightSeq: number | null;
      key: string;
    };

/** The label row above one run of changed lines in `Full file` mode. */
export type RunHeaderRow = {
  kind: "run-header";
  runIndex: number;
  totalRuns: number;
  add: number;
  del: number;
  key: string;
};

/** `+4 −3`, leaving out a side with no lines. */
export const countsLabel = (add: number, del: number): string =>
  [add > 0 && `+${add}`, del > 0 && `−${del}`].filter(Boolean).join(" ");

function countChanges(lines: readonly DiffLine[]): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const line of lines) {
    if (line.kind === "add") add++;
    else if (line.kind === "del") del++;
  }
  return { add, del };
}

/** Flatten hunks into header + line rows, in render order. Keys are stable for
 * a given diff so the virtualizer can track rows across re-renders. */
export function flattenUnified(hunks: DiffHunk[]): UnifiedRow[] {
  const rows: UnifiedRow[] = [];
  let seq = 0;
  hunks.forEach((hunk, h) => {
    rows.push({ kind: "header", header: hunk.header, hunkIndex: h, ...countChanges(hunk.lines), key: `h${h}` });
    hunk.lines.forEach((line, l) =>
      rows.push({ kind: "line", line, hunkIndex: h, lineIndex: l, seq: seq++, key: `h${h}l${l}` }),
    );
  });
  return rows;
}

// Pair deletions with their corresponding additions so a modified line shows
// the old text on the left and the new text on the right of the *same* row.
// Context lines mirror on both sides; a pure add/del leaves the opposite half
// blank.
export function toSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].kind === "ctx") {
      const cell = { line: lines[i], lineIndex: i };
      rows.push({ left: cell, right: cell });
      i++;
      continue;
    }
    const dels: SplitCell[] = [];
    const adds: SplitCell[] = [];
    while (i < lines.length && lines[i].kind === "del") {
      dels.push({ line: lines[i], lineIndex: i });
      i++;
    }
    while (i < lines.length && lines[i].kind === "add") {
      adds.push({ line: lines[i], lineIndex: i });
      i++;
    }
    const n = Math.max(dels.length, adds.length);
    for (let k = 0; k < n; k++) {
      rows.push({ left: dels[k] ?? null, right: adds[k] ?? null });
    }
  }
  return rows;
}

/** Flatten hunks into header + paired split rows, in render order. */
export function flattenSplit(hunks: DiffHunk[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = [];
  // Global line offset of the current hunk, so a half's seq indexes the shared
  // `buildLineMeta` list (a deletion comments on the left, an addition/context on
  // the right — context is handled on the right only to avoid a duplicate handle).
  let base = 0;
  hunks.forEach((hunk, h) => {
    rows.push({ kind: "header", header: hunk.header, hunkIndex: h, ...countChanges(hunk.lines), key: `h${h}` });
    toSplitRows(hunk.lines).forEach((row, r) => {
      const leftSeq = row.left && row.left.line.kind === "del" ? base + row.left.lineIndex : null;
      const rightSeq = row.right ? base + row.right.lineIndex : null;
      rows.push({ kind: "row", row, hunkIndex: h, leftSeq, rightSeq, key: `h${h}r${r}` });
    });
    base += hunk.lines.length;
  });
  return rows;
}

function rowLines(row: UnifiedRow | SplitDiffRow): DiffLine[] {
  if (row.kind === "line") return [row.line];
  if (row.kind === "row") return [row.row.left, row.row.right].flatMap((cell) => (cell ? [cell.line] : []));
  return [];
}

/** Whole-file rows: drop the `@@` headers and put a label above each run of
 * changed lines. Runs split where `diffNavigationTargets` splits them, so
 * "Change 2 of 3" and the header's `2 / 3` name the same place. */
export function labelRuns<R extends UnifiedRow | SplitDiffRow>(
  rows: readonly R[],
): (Exclude<R, { kind: "header" }> | RunHeaderRow)[] {
  const out: (Exclude<R, { kind: "header" }> | RunHeaderRow)[] = [];
  const runs: RunHeaderRow[] = [];
  let run: RunHeaderRow | null = null;
  for (const row of rows) {
    const { add, del } = countChanges(rowLines(row));
    if (add + del === 0) {
      run = null;
    } else {
      if (!run) {
        run = { kind: "run-header", runIndex: runs.length, totalRuns: 0, add: 0, del: 0, key: `run${runs.length}` };
        runs.push(run);
        out.push(run);
      }
      run.add += add;
      run.del += del;
    }
    if (row.kind !== "header") out.push(row as Exclude<R, { kind: "header" }>);
  }
  for (const r of runs) r.totalRuns = runs.length;
  return out;
}

/** The header or run label that owns the focused row, or null without one. */
export function currentHeaderIndex(rows: readonly { kind: string }[], focusIndex: number | null): number | null {
  for (let i = focusIndex ?? -1; i >= 0; i--) {
    if (rows[i].kind === "header" || rows[i].kind === "run-header") return i;
  }
  return null;
}
