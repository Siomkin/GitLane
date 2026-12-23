// What the user did to the blocks outside the conflicts: applied or ignored a
// one-side change, or typed over the lines. Conflict decisions stay in the
// resolver's `choices`, shared with the Inline editor.

import type { ConflictFileContent } from "@/lib/api";
import { endsWithNewline, splitFileLines, usesCrlf, type Region } from "@/features/conflicts/conflictModel";
import { restoreEndings, stripCr } from "./lineDiff";
import { mergeFileOf, type MergeBlock } from "./mergeBlocks";

export type BlockEdit = { kind: "apply" } | { kind: "ignore" } | { kind: "custom"; lines: string[] };

/** One file's edits by block index. Blocks are cut from the exact worktree text
 * `from`, so the edits mean nothing against any other text (GL-180). */
export interface FileBlockEdits {
  from: string;
  blocks: Record<number, BlockEdit>;
}

const NONE: Record<number, BlockEdit> = {};

/** The edits that still apply to `content`. */
export const editsFor = (
  edits: FileBlockEdits | undefined,
  content: ConflictFileContent,
): Record<number, BlockEdit> => (edits?.from === content.content ? edits.blocks : NONE);

export const isOneSided = (block: MergeBlock) => block.kind === "left" || block.kind === "right";

/** Indexes of the one-side changes nobody applied or ignored yet. */
export const pendingBlocks = (blocks: MergeBlock[], edits: Record<number, BlockEdit>): number[] =>
  blocks.flatMap((block, idx) => (isOneSided(block) && !edits[idx] ? [idx] : []));

/** The lines a non-conflict block puts in the result. Undecided: git's merge. */
export function blockLines(block: MergeBlock, edit: BlockEdit | undefined): string[] {
  if (edit?.kind === "custom") return edit.lines;
  if (edit?.kind === "ignore") return block.base ?? block.merged;
  return block.merged;
}

/** The parsed regions with the block edits written into their context lines. */
export function editedRegions(
  content: ConflictFileContent,
  edits: Record<number, BlockEdit>,
): Region[] {
  const { regions, blocks } = mergeFileOf(content);
  if (Object.keys(edits).length === 0) return regions;
  const crlf = usesCrlf(splitFileLines(content.content));
  const lines: string[][] = regions.map(() => []);
  blocks.forEach((block, idx) => {
    if (block.kind === "conflict") return;
    const own = blockLines(block, edits[idx]);
    let from = block.merged;
    // The file's last line has no ending to keep once something follows it.
    if (crlf && idx === blocks.length - 1 && from.length > 0 && !endsWithNewline(content.content))
      from = [...from.slice(0, -1), `${stripCr(from[from.length - 1])}\r`];
    const text = own === block.merged ? own : restoreEndings(own, from, crlf);
    lines[block.regionIdx] = lines[block.regionIdx].concat(text);
  });
  return regions.map((region, idx) => (region.kind === "ctx" ? { kind: "ctx", lines: lines[idx] } : region));
}

/** The lines a textarea holds. Its value can't tell one blank line from none:
 * erasing a line's last character leaves it blank, clearing more removes it,
 * and Enter in an empty block adds the first blank line. */
export function typedLines(value: string, before: string[]): string[] {
  if (value === "") return before.length === 1 && stripCr(before[0]).length === 1 ? [""] : [];
  if (value === "\n" && before.length === 0) return [""];
  return value.split("\n");
}

/** A blank line is an empty textarea, which reports no change when it goes. */
export const erasesBlankLine = (key: string, lines: string[]) =>
  (key === "Backspace" || key === "Delete") && lines.length === 1 && stripCr(lines[0]) === "";
