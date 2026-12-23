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

/** The changed ranges of one line. Only conflicts mark whole new lines: in a
 * one-side addition every line is new, and the tint already says so. */
export function marksFor(block: MergeBlock, side: "ours" | "theirs", index: number): CharRange[] | undefined {
  const line = stripCr(block[side][index] ?? "");
  const old = counterparts(block, side)[index];
  if (old === undefined) return undefined;
  if (old !== null) return wordDiff(old, line)?.b;
  const indent = line.length - line.trimStart().length;
  return block.kind === "conflict" && line.trim() ? [[indent, line.length]] : undefined;
}
