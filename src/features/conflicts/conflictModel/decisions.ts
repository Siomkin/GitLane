// Turning decisions into output: which side (or which lines) a region
// resolves to, whether the file is fully decided, and the resolved text and
// rows that follow.

import type {
  ConflictRegion,
  HunkChoice,
  Region,
  RegionDecision,
  ResolvedRow,
} from "./types";
import {
  conflictRegionCount,
  endsWithNewline,
  hasMalformedHunk,
  usesCrlf,
} from "./parse";
import { restoreEndings } from "@/features/conflicts/three-way/lineDiff";

/** The decision a hunk's choice boils down to, for counting and rendering. */
export function effectiveDecision(choice: HunkChoice | undefined): RegionDecision | undefined {
  return choice?.kind === "whole" ? choice.decision : choice?.kind;
}

/** How many conflict hunks have a choice recorded. */
export function decidedCount(
  regions: Region[],
  choices: Record<number, HunkChoice> = {},
): number {
  let n = 0;
  regions.forEach((r, idx) => {
    if (r.kind === "cf" && effectiveDecision(choices[idx])) n += 1;
  });
  return n;
}

/** True when every conflict hunk has been decided (file ready to stage). */
export function isResolved(
  regions: Region[],
  choices: Record<number, HunkChoice> = {},
): boolean {
  return (
    conflictRegionCount(regions) > 0 &&
    !hasMalformedHunk(regions) &&
    decidedCount(regions, choices) === conflictRegionCount(regions)
  );
}

/**
 * Reconstruct the merged file text from the user's per-hunk choices. Context
 * regions pass through unchanged; conflict hunks emit the chosen side(s).
 * Undecided hunks are dropped, so callers should only build text once
 * {@link isResolved} is true.
 *
 * `trailingNewline` should reflect whether the *original* conflicted file ended
 * with a newline (see {@link endsWithNewline}); pass `false` to avoid adding one
 * to a file that didn't have it, which would otherwise be a spurious content
 * change beyond the resolution. Defaults to `true` (the common case).
 */
export function buildResolved(
  regions: Region[],
  choices: Record<number, HunkChoice>,
  trailingNewline = true,
): string {
  const crlf = usesCrlf(regions.flatMap((r) => (r.kind === "ctx" ? r.lines : r.ours.concat(r.theirs))));
  const out = regions.flatMap((region, idx) => {
    if (region.kind === "ctx") return region.lines;
    // One choice for the whole model: the text is the rows without their side
    // provenance, so the two can never drift apart.
    const lines = resolvedRows(region, choices[idx]).map((r) => r.line);
    // Typed lines come from a textarea, which drops the CR.
    return choices[idx]?.kind === "custom" ? restoreEndings(lines, region.ours.concat(region.theirs), crlf) : lines;
  });
  // A resolution that contributes no lines (e.g. accepting an empty side for a
  // whole-file conflict) is a genuinely empty file — return "" rather than the
  // lone "\n" that `join("\n") + "\n"` would produce, which would corrupt an
  // intended empty resolution.
  if (out.length === 0) return "";
  const text = out.join("\n");
  return trailingNewline ? text + "\n" : text.replace(/\r$/, "");
}

/** The lines a decided hunk contributes, with their side, for rendering the
 * resolved result (mirrors {@link buildResolved} but keeps side provenance). */
export function resolvedRows(
  region: ConflictRegion,
  choice: HunkChoice | undefined,
): ResolvedRow[] {
  switch (choice?.kind) {
    case "custom":
      return choice.lines.map((line) => ({ line, side: "ai" }));
    case "whole":
      if (choice.decision === "ours") return region.ours.map((line) => ({ line, side: "a" }));
      if (choice.decision === "theirs") return region.theirs.map((line) => ({ line, side: "b" }));
      return [
        ...region.ours.map((line) => ({ line, side: "a" as const })),
        ...region.theirs.map((line) => ({ line, side: "b" as const })),
      ];
    case "lines":
      return [
        ...region.ours.filter((_, i) => choice.selection.has(`a:${i}`)).map((line) => ({ line, side: "a" as const })),
        ...region.theirs.filter((_, i) => choice.selection.has(`b:${i}`)).map((line) => ({ line, side: "b" as const })),
      ];
    default:
      return [];
  }
}
