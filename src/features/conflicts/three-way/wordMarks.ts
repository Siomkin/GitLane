// Which words of a side's line to mark: what changed against the ancestor, or
// against the other side when there is no ancestor.

import { wordDiff, type CharRange } from "@/lib/wordDiff";
import { diffLines, stripCr } from "./lineDiff";
import type { MergeBlock } from "./mergeBlocks";

/** Per line: the line it replaced, null when it is new, undefined when unchanged. */
type Counterparts = (string | null | undefined)[];

const cache = new WeakMap<MergeBlock, Partial<Record<"ours" | "theirs", Counterparts>>>();

function counterparts(block: MergeBlock, side: "ours" | "theirs"): Counterparts {
  const known = cache.get(block) ?? {};
  cache.set(block, known);
  return (known[side] ??= pairLines(block, side));
}

function pairLines(block: MergeBlock, side: "ours" | "theirs"): Counterparts {
  const against = block.base ?? (side === "ours" ? block.theirs : block.ours);
  const out: Counterparts = new Array(block[side].length).fill(undefined);
  for (const c of diffLines(against, block[side]) ?? []) {
    for (let j = c.b0; j < c.b1; j++) {
      const i = c.a0 + (j - c.b0);
      out[j] = i < c.a1 ? stripCr(against[i]) : null;
    }
  }
  return out;
}

/** The changed ranges of one line. A wholly new line has none: the block's tint
 * already says it, and marking every word makes it hard to read. */
export function marksFor(block: MergeBlock, side: "ours" | "theirs", index: number): CharRange[] | undefined {
  const line = stripCr(block[side][index] ?? "");
  const old = counterparts(block, side)[index];
  return typeof old === "string" ? joinRanges(line, wordDiff(old, line)?.b ?? []) : undefined;
}

const baseCache = new WeakMap<MergeBlock, CharRange[][]>();

/** The ranges of one ancestor line that either side of a conflict changed. */
export function baseMarksFor(block: MergeBlock, index: number): CharRange[] | undefined {
  let marks = baseCache.get(block);
  if (!marks) baseCache.set(block, (marks = markBase(block)));
  return marks[index];
}

function markBase(block: MergeBlock): CharRange[][] {
  const base = (block.base ?? []).map(stripCr);
  const found: CharRange[][] = base.map(() => []);
  for (const side of [block.ours, block.theirs]) {
    for (const c of diffLines(base, side) ?? []) {
      for (let i = c.a0; i < c.a1; i++) {
        const j = c.b0 + (i - c.a0);
        if (j < c.b1) found[i].push(...(wordDiff(base[i], stripCr(side[j]))?.a ?? []));
      }
    }
  }
  return found.map((ranges, i) => joinRanges(base[i], ranges));
}

/** Sorted, with ranges joined when they overlap or only spaces part them. */
function joinRanges(line: string, ranges: CharRange[]): CharRange[] {
  const out: CharRange[] = [];
  for (const [from, to] of ranges.filter(([a, b]) => a < b).sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && !line.slice(last[1], from).trim()) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}
