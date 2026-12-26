// Turns merge blocks and the user's decisions into rows. The three columns
// share one vertical position per row, so every block is as tall as its tallest
// column and the shorter ones are padded.

import { resolvedRows, type ConflictRegion, type HunkChoice } from "@/features/conflicts/conflictModel";
import { widestLineIndex } from "@/lib/widestLine";
import { blockLines, isOneSided, type BlockEdit } from "./blockEdits";
import { flatten, type MergeBlock, type MergeFile } from "./mergeBlocks";

export interface LayoutItem {
  block: MergeBlock;
  /** Index into the file's blocks — the block edit key. */
  idx: number;
  /** First row and row count, shared by all columns. */
  top: number;
  height: number;
  /** Rows taken by the title bar above an agent's whole-file rewrite. Conflicts
   * have none, so their lines stay level in all three columns. */
  header: 0 | 1;
  /** The Result lines on screen: for an undecided conflict or a pending change
   * that is what the ancestor had. */
  result: string[];
  /** 1-based position among the conflicts. */
  conflictNo: number | null;
  /** Resolved, applied, ignored or typed over — so it can be undone. */
  decided: boolean;
  /** Undecided one-side change that only adds lines: Result has none to show. */
  placeholder: boolean;
  /** An agent's whole-file rewrite, which has no blocks of its own. */
  rewrite: boolean;
  choice?: HunkChoice;
  edit?: BlockEdit;
  /** 1-based line number of the block's first line in each column. */
  startNo: { ours: number; result: number; theirs: number };
}

export interface ThreeWayLayout {
  items: LayoutItem[];
  rows: number;
  /** Each column's longest line, which sets its sideways scroll width. */
  widest: { ours: string; result: string; theirs: string };
}

const widestCache = new WeakMap<string[], string>();

function widestOf(lines: string[]): string {
  let line = widestCache.get(lines);
  if (line === undefined) widestCache.set(lines, (line = lines[widestLineIndex(lines)] ?? ""));
  return line;
}

function rewriteItem(file: MergeFile, text: string): Omit<LayoutItem, "top" | "height" | "startNo"> {
  const block: MergeBlock = {
    kind: "context",
    regionIdx: 0,
    ours: flatten(file.regions, "ours").lines,
    theirs: flatten(file.regions, "theirs").lines,
    merged: [],
    base: null,
    baseStart: null,
  };
  const result = text.replace(/\r?\n$/, "").split("\n");
  return { block, idx: 0, header: 1, result, conflictNo: null, decided: true, placeholder: false, rewrite: true };
}

export function layoutFile(
  file: MergeFile,
  choices: Record<number, HunkChoice>,
  edits: Record<number, BlockEdit>,
  rewrite: string | null = null,
): ThreeWayLayout {
  let conflictNo = 0;
  const parts =
    rewrite !== null
      ? [rewriteItem(file, rewrite)]
      : file.blocks.map((block, idx) => {
          if (block.kind === "conflict") {
            const choice = choices[block.regionIdx];
            const region = file.regions[block.regionIdx] as ConflictRegion;
            const result = choice ? resolvedRows(region, choice).map((r) => r.line) : (block.base ?? []);
            conflictNo += 1;
            return { block, idx, header: 0 as const, result, conflictNo, decided: !!choice, placeholder: false, rewrite: false, choice };
          }
          const edit = edits[idx];
          const pending = isOneSided(block) && !edit;
          const result = pending ? (block.base ?? []) : blockLines(block, edit);
          return {
            block, idx, header: 0 as const, result, conflictNo: null, decided: !!edit,
            placeholder: pending && result.length === 0, rewrite: false, edit,
          };
        });

  let top = 0;
  const no = { ours: 1, result: 1, theirs: 1 };
  const items = parts.map((part): LayoutItem => {
    const { block, header, result } = part;
    const height = header + Math.max(block.ours.length, block.theirs.length, result.length, 1);
    const item = { ...part, top, height, startNo: { ...no } };
    top += height;
    no.ours += block.ours.length;
    no.theirs += block.theirs.length;
    no.result += result.length;
    return item;
  });
  const widest = (lines: (item: LayoutItem) => string[]) => widestOf(items.map((item) => widestOf(lines(item))));
  return {
    items,
    rows: top,
    widest: {
      ours: widest((i) => i.block.ours),
      result: widest((i) => i.result),
      theirs: widest((i) => i.block.theirs),
    },
  };
}
