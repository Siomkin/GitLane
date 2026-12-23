// Cuts a conflicted file into the blocks the three-way view shows.
//
// Git's worktree copy is the authority: its markers say where the conflicts
// are, and everything between them is git's own auto-merge. What the markers do
// not say is which of those lines came from one side only. The index stages do:
// a run that differs from Theirs was changed by Yours, and the other way round.
// Comparing against git's result (instead of re-running a diff3 and hoping it
// cuts the same hunks) works whatever merge algorithm or driver git used.

import type { ConflictFileContent } from "@/lib/api";
import {
  hasMalformedHunk,
  parseConflict,
  splitFileLines,
  type ConflictRegion,
  type Region,
} from "@/features/conflicts/conflictModel";
import { diffLines, type Chunk } from "./lineDiff";

export interface MergeBlock {
  /** "left" / "right": a non-conflicting change only Yours / only Theirs made. */
  kind: "context" | "left" | "right" | "conflict";
  /** Region in `parseConflict` — a conflict's decision key. */
  regionIdx: number;
  ours: string[];
  theirs: string[];
  /** Git's merged lines; empty for a conflict. */
  merged: string[];
  /** The common ancestor's lines; null when a conflict has no known ancestor. */
  base: string[] | null;
  /** 1-based line of `base` in the ancestor, when it was read from stage 1. */
  baseStart: number | null;
}

export interface MergeFile {
  regions: Region[];
  blocks: MergeBlock[];
}

/** A one-side change located inside a context region: `[start, end)` of the
 * merged lines replaced `old`. */
interface Edit {
  side: "left" | "right";
  start: number;
  end: number;
  old: string[];
}

const cache = new WeakMap<ConflictFileContent, MergeFile>();

/** Parse and cut one file, memoized on the loaded content object. */
export function mergeFileOf(content: ConflictFileContent): MergeFile {
  let file = cache.get(content);
  if (!file) cache.set(content, (file = buildMergeFile(content)));
  return file;
}

function buildMergeFile(content: ConflictFileContent): MergeFile {
  if (content.binary) return { regions: [], blocks: [] };
  const regions = parseConflict(content.content);
  const conflicted = regions.some((r) => r.kind === "cf");
  const staged = conflicted && !hasMalformedHunk(regions);
  const edits = staged ? oneSidedEdits(regions, content) : null;
  const baseOf = staged ? baseLocator(regions, content.base) : () => null;
  const blocks = regions.flatMap((region, regionIdx) => {
    if (region.kind === "ctx") return contextBlocks(region.lines, regionIdx, edits?.[regionIdx] ?? []);
    return [conflictBlock(region, regionIdx, baseOf(regionIdx))];
  });
  return { regions, blocks };
}

function conflictBlock(
  region: ConflictRegion,
  regionIdx: number,
  stage: { lines: string[]; start: number } | null,
): MergeBlock {
  return {
    kind: "conflict",
    regionIdx,
    ours: region.ours,
    theirs: region.theirs,
    merged: [],
    base: region.base ?? stage?.lines ?? null,
    baseStart: stage?.start ?? null,
  };
}

/** The file with every conflict resolved to one side, and where each region
 * starts in it. */
export function flatten(regions: Region[], side: "ours" | "theirs") {
  const lines: string[] = [];
  const starts: number[] = [];
  for (const region of regions) {
    starts.push(lines.length);
    for (const line of region.kind === "ctx" ? region.lines : region[side]) lines.push(line);
  }
  return { lines, starts };
}

/** The one-side changes per region index, or null when they can't be told apart:
 * no stages (older remote agent), or a change that reaches into a conflict. */
function oneSidedEdits(regions: Region[], content: ConflictFileContent): Edit[][] | null {
  if (content.ours === null || content.theirs === null) return null;
  const out: Edit[][] = regions.map(() => []);
  // Taking Yours everywhere differs from the Yours stage only by what Theirs changed.
  for (const [stage, own, side] of [
    [content.ours, "ours", "right"],
    [content.theirs, "theirs", "left"],
  ] as const) {
    const old = splitFileLines(stage);
    const { lines, starts } = flatten(regions, own);
    const chunks = diffLines(old, lines);
    if (!chunks) return null;
    for (const chunk of chunks) {
      const regionIdx = regions.findIndex(
        (region, idx) =>
          region.kind === "ctx" &&
          starts[idx] <= chunk.b0 &&
          chunk.b1 <= starts[idx] + region.lines.length,
      );
      if (regionIdx < 0) return null;
      out[regionIdx].push({
        side,
        start: chunk.b0 - starts[regionIdx],
        end: chunk.b1 - starts[regionIdx],
        old: old.slice(chunk.a0, chunk.a1),
      });
    }
  }
  return out;
}

/** `lines[start, end)` as one side had it, before the given changes. */
function before(lines: string[], start: number, end: number, edits: Edit[]): string[] {
  let out: string[] = [];
  let at = start;
  for (const edit of edits) {
    out = out.concat(lines.slice(at, edit.start), edit.old);
    at = edit.end;
  }
  return out.concat(lines.slice(at, end));
}

function contextBlocks(lines: string[], regionIdx: number, edits: Edit[]): MergeBlock[] {
  const blocks: MergeBlock[] = [];
  const plain = (start: number, end: number) => {
    if (start === end) return;
    const merged = lines.slice(start, end);
    blocks.push({ kind: "context", regionIdx, ours: merged, theirs: merged, merged, base: null, baseStart: null });
  };
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  let at = 0;
  for (let i = 0; i < sorted.length; ) {
    const group = [sorted[i++]];
    const { start } = group[0];
    let { end } = group[0];
    // A run both sides disagree with is an edit made outside the merge: it is
    // nobody's pending change, so it stays exactly as it is on disk.
    while (i < sorted.length && (sorted[i].start < end || (sorted[i].start === start && sorted[i].end === end))) {
      end = Math.max(end, sorted[i].end);
      group.push(sorted[i++]);
    }
    plain(at, start);
    const merged = lines.slice(start, end);
    const left = group.filter((edit) => edit.side === "left");
    const right = group.filter((edit) => edit.side === "right");
    const ours = before(lines, start, end, right);
    const theirs = before(lines, start, end, left);
    const kind = left.length === 0 ? "right" : right.length === 0 ? "left" : "context";
    const base = kind === "left" ? theirs : kind === "right" ? ours : null;
    blocks.push({ kind, regionIdx, ours, theirs, merged, base, baseStart: null });
    at = end;
  }
  plain(at, lines.length);
  return blocks;
}

/** Position `p` of the new text in the old one. A change touching `p` counts as
 * part of the range that starts (or ends) there. */
function toOld(chunks: Chunk[], p: number, edge: "start" | "end"): number {
  let delta = 0;
  for (const c of chunks) {
    if (c.b0 > p) break;
    const touches =
      c.b0 === c.b1 ? c.b0 === p : edge === "start" ? p < c.b1 : c.b0 < p && p <= c.b1;
    if (touches) return edge === "start" ? c.a0 : c.a1;
    if (c.b1 <= p) delta = c.a1 - c.b1;
  }
  return p + delta;
}

/** Looks a conflict's lines up in the stage-1 ancestor. */
function baseLocator(regions: Region[], base: string | null) {
  if (base === null) return () => null;
  const old = splitFileLines(base);
  const { lines, starts } = flatten(regions, "ours");
  const chunks = diffLines(old, lines);
  if (!chunks) return () => null;
  return (regionIdx: number) => {
    const region = regions[regionIdx] as ConflictRegion;
    const start = toOld(chunks, starts[regionIdx], "start");
    const end = toOld(chunks, starts[regionIdx] + region.ours.length, "end");
    return { lines: old.slice(start, end), start: start + 1 };
  };
}
