// The per-line editor model — the pane rows a region expands into when the
// user picks individual lines rather than a whole side.

import type {
  ConflictRegion,
  HunkChoice,
  LineEditor,
  LineSelection,
  OutputRow,
  PaneRow,
  Region,
  Token,
  WholeDecision,
} from "./types";
import { tokenize } from "./tokenize";

export type EditorSide = "a" | "b";

const sideKeys = (region: ConflictRegion, side: EditorSide): string[] =>
  (side === "a" ? region.ours : region.theirs).map((_, i) => `${side}:${i}`);

/** The lines ticked for a hunk: its picks, or those a whole side stands for. */
export function pickSelection(region: ConflictRegion, choice: HunkChoice | undefined): LineSelection {
  if (choice?.kind === "lines") return choice.selection;
  const taken = choice?.kind === "whole" ? choice.decision : null;
  return new Set([
    ...(taken === "ours" || taken === "both" ? sideKeys(region, "a") : []),
    ...(taken === "theirs" || taken === "both" ? sideKeys(region, "b") : []),
  ]);
}

/** The selection after ticking or unticking one line. */
export function toggledLine(current: LineSelection, side: EditorSide, lineIdx: number): LineSelection {
  const next = new Set(current);
  const key = `${side}:${lineIdx}`;
  if (!next.delete(key)) next.add(key);
  return next;
}

/** The selection after switching one side's whole block on or off. */
export function withBlock(
  current: LineSelection,
  region: ConflictRegion,
  side: EditorSide,
  on: boolean,
): LineSelection {
  const next = new Set(current);
  for (const key of sideKeys(region, side)) {
    if (on) next.add(key);
    else next.delete(key);
  }
  return next;
}

/** The whole side a selection amounts to, so every view names it the same way;
 * null when it is only some of the lines. */
export function wholeSideOf(region: ConflictRegion, selection: LineSelection): WholeDecision | null {
  const a = sideKeys(region, "a").filter((key) => selection.has(key)).length;
  const b = sideKeys(region, "b").filter((key) => selection.has(key)).length;
  if (a + b === 0 || (a > 0 && a < region.ours.length) || (b > 0 && b < region.theirs.length)) return null;
  return a === 0 ? "theirs" : b === 0 ? "ours" : "both";
}

/** Lines the picks can't stand for: typed text, or a side that has none. */
export function unpickedLines(region: ConflictRegion, choice: HunkChoice | undefined): string[] | undefined {
  if (choice?.kind === "custom") return choice.lines;
  return choice?.kind === "whole" && pickSelection(region, choice).size === 0 ? [] : undefined;
}

/**
 * Build the three-pane line editor view-model (ours pane, theirs pane, merged
 * output) from the parsed regions and a per-hunk effective line selection. The
 * Output pane shows context lines, then for each hunk either the picked lines
 * (in ours-then-theirs order) or a "pick lines" placeholder. Pure — the
 * component paints these rows and wires the callbacks by (regionIdx, side,
 * lineIdx). Mirrors the reference design's `buildLineEditor`.
 */
export function buildLineEditor(
  regions: Region[],
  selectionFor: (idx: number) => LineSelection,
  /** Custom (rewritten) lines for a hunk, when it was resolved that way. */
  customFor: (idx: number) => string[] | undefined = () => undefined,
): LineEditor {
  const aRows: PaneRow[] = [];
  const bRows: PaneRow[] = [];
  const outRows: OutputRow[] = [];
  let aNo = 0;
  let bNo = 0;
  let oNo = 0;
  let conflictNo = 0;
  let aTot = 0;
  let aSel = 0;
  let bTot = 0;
  let bSel = 0;

  regions.forEach((region, idx) => {
    if (region.kind === "ctx") {
      region.lines.forEach((line) => {
        const tokens = tokenize(line);
        aRows.push(ctxRow(++aNo, tokens, "a", idx));
        bRows.push(ctxRow(++bNo, tokens, "b", idx));
        outRows.push({
          kind: "line", no: ++oNo, text: line, tokens, side: "a",
          regionIdx: idx, lineIdx: -1, removable: false,
        });
      });
      return;
    }

    conflictNo += 1;
    const sel = selectionFor(idx);
    const aAll = region.ours.length > 0 && region.ours.every((_, i) => sel.has(`a:${i}`));
    const aSome = region.ours.some((_, i) => sel.has(`a:${i}`));
    const bAll = region.theirs.length > 0 && region.theirs.every((_, i) => sel.has(`b:${i}`));
    const bSome = region.theirs.some((_, i) => sel.has(`b:${i}`));

    // A custom resolution owns the hunk's output — including an empty one,
    // which is a deliberate "drop both sides", not an undecided hunk.
    const custom = customFor(idx);
    region.ours.forEach((line, i) => {
      // Typed text stays when a whole side is accepted, so it doesn't count.
      if (!custom) aTot += 1;
      const picked = sel.has(`a:${i}`);
      if (picked) aSel += 1;
      aRows.push({
        no: ++aNo, tokens: tokenize(line), conflict: true, picked, side: "a", regionIdx: idx,
        lineIdx: i, blockFirst: i === 0, blockAll: aAll, blockSome: aSome && !aAll,
      });
    });
    region.theirs.forEach((line, i) => {
      if (!custom) bTot += 1;
      const picked = sel.has(`b:${i}`);
      if (picked) bSel += 1;
      bRows.push({
        no: ++bNo, tokens: tokenize(line), conflict: true, picked, side: "b", regionIdx: idx,
        lineIdx: i, blockFirst: i === 0, blockAll: bAll, blockSome: bSome && !bAll,
      });
    });

    if (custom) {
      custom.forEach((line, i) =>
        outRows.push({
          kind: "line", no: ++oNo, text: line, tokens: tokenize(line), side: "ai",
          regionIdx: idx, lineIdx: i, removable: false,
        }),
      );
      if (custom.length === 0) {
        outRows.push({ kind: "placeholder", conflictNo, regionIdx: idx, dropped: true });
      }
      return;
    }

    const picks: { line: string; side: "a" | "b"; i: number }[] = [];
    region.ours.forEach((line, i) => {
      if (sel.has(`a:${i}`)) picks.push({ line, side: "a", i });
    });
    region.theirs.forEach((line, i) => {
      if (sel.has(`b:${i}`)) picks.push({ line, side: "b", i });
    });
    if (picks.length === 0) {
      outRows.push({ kind: "placeholder", conflictNo, regionIdx: idx });
    } else {
      picks.forEach((p) =>
        outRows.push({
          kind: "line", no: ++oNo, text: p.line, tokens: tokenize(p.line), side: p.side,
          regionIdx: idx, lineIdx: p.i, removable: true,
        }),
      );
    }
  });

  return {
    aRows,
    bRows,
    outRows,
    aAll: aTot > 0 && aSel === aTot,
    aSome: aSel > 0 && aSel < aTot,
    bAll: bTot > 0 && bSel === bTot,
    bSome: bSel > 0 && bSel < bTot,
  };
}

function ctxRow(no: number, tokens: Token[], side: "a" | "b", regionIdx: number): PaneRow {
  return { no, tokens, conflict: false, picked: false, side, regionIdx, lineIdx: -1, blockFirst: false, blockAll: false, blockSome: false };
}
