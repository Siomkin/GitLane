// Pure view-model for the Include diff: where a file sits in the changed-file
// list, stepping between differences (wrapping into the neighbouring file), the
// header counts, and why a control is unavailable.

import type { DiffLineRange, Difference, FileDiff, FileDifferences } from "@/lib/api";
import { i18n } from "@/lib/i18n";
import { DiffWhitespace } from "@/lib/ui";
import { diffNavigationTargets, type HunkFocusTarget } from "@/features/review/diff-hunk-nav";

/** `index` of `path` in `order` (-1 when absent) and the list length. */
export function filePosition(order: string[], path: string): { index: number; total: number } {
  return { index: order.indexOf(path), total: order.length };
}

/** The path `step` places from `path`, or null past either end. */
export function neighbourFile(order: string[], path: string, step: 1 | -1): string | null {
  const index = order.indexOf(path);
  if (index < 0) return order[0] ?? null;
  return order[index + step] ?? null;
}

export function differenceCounts(differences: Difference[]): { total: number; included: number } {
  return {
    total: differences.length,
    included: differences.filter((d) => d.inclusion === "included").length,
  };
}

export const countsLabel = ({ total, included }: { total: number; included: number }) =>
  i18n.t("review:include.counts", { count: total, included });

/** Every place difference navigation can land, in order. A diff the backend does
 * not split into differences (whitespace ignored, renamed, copied, truncated)
 * still has changes to visit, so its hunks or changed runs stand in. */
export function navigationTargets(data: FileDifferences | null): HunkFocusTarget[] {
  if (!data) return [];
  if (data.differences.length > 0) {
    return data.differences.map((d) => ({ hunkIndex: d.hunkIndex, lineIndex: d.lineStart }));
  }
  return diffNavigationTargets(data.diff && { ...data.diff, wholeFile: data.wholeFile });
}

/** Which end of a file difference navigation lands on when it enters the file. */
export const DifferenceEdge = {
  First: "first",
  Last: "last",
} as const;
export type DifferenceEdge = (typeof DifferenceEdge)[keyof typeof DifferenceEdge];

/** Where stepping from `current` lands: another difference in this file, or the
 * neighbouring file (`edge` says which end of it to land on). */
export type DifferenceStep = { kind: "here"; index: number } | { kind: "file"; edge: DifferenceEdge };

export function stepDifference(count: number, current: number | null, step: 1 | -1): DifferenceStep {
  if (count === 0) return { kind: "file", edge: step === 1 ? DifferenceEdge.First : DifferenceEdge.Last };
  if (current == null) return { kind: "here", index: step === 1 ? 0 : count - 1 };
  const next = current + step;
  if (next < 0) return { kind: "file", edge: DifferenceEdge.Last };
  if (next >= count) return { kind: "file", edge: DifferenceEdge.First };
  return { kind: "here", index: next };
}

/** Why revert is unavailable on a difference, or null when it is offered. */
export function revertUnavailableReason(difference: Difference): string | null {
  if (difference.inclusion === "included") return i18n.t("review:include.revertUnavailableIncluded");
  if (difference.inclusion === "partial") return i18n.t("review:include.revertUnavailablePartial");
  return null;
}

/** What the header buttons of a hunk act on, or null when it holds no difference. */
export function hunkTarget(
  differences: Difference[],
  hunkIndex: number,
): {
  /** Every difference is staged, so the button unstages. */
  unstage: boolean;
  ranges: DiffLineRange[];
  /** Some difference has no range to act on. */
  stuck: boolean;
  /** Some, but not all, of the hunk is staged. */
  partlyStaged: boolean;
} | null {
  const inHunk = differences.filter((d) => d.hunkIndex === hunkIndex);
  if (inHunk.length === 0) return null;
  const unstage = inHunk.every((d) => d.inclusion === "included");
  const sides = unstage
    ? inHunk.map((d) => d.unstage)
    : inHunk.filter((d) => d.inclusion !== "included").map((d) => d.stage);
  return {
    unstage,
    ranges: sides.flat(),
    stuck: sides.some((ranges) => ranges.length === 0),
    partlyStaged: !unstage && inHunk.some((d) => d.inclusion !== "excluded"),
  };
}

/** Why the file shows no per-difference controls, or null when it does. */
export function wholeFileReason(
  diff: FileDiff,
  differences: Difference[],
  whitespace: DiffWhitespace = DiffWhitespace.None,
): string | null {
  if (whitespace !== DiffWhitespace.None && !diff.binary && diff.hunks.length > 0) {
    return i18n.t("review:include.wholeFileReason.whitespaceIgnored");
  }
  if (differences.length > 0) return null;
  if (diff.hunks.length === 0) return null;
  // Include review cannot load the rest, so do not ask for it.
  if (diff.truncated) return i18n.t("review:diff.truncatedDefault");
  if (diff.binary) return i18n.t("review:hunkUnavailable.binary");
  if (diff.status === "U") return i18n.t("review:include.wholeFileReason.untracked");
  if (diff.status === "R") return i18n.t("review:include.wholeFileReason.renamed");
  if (diff.status === "C") return i18n.t("review:include.wholeFileReason.copied");
  if (diff.status === "T") return i18n.t("review:include.wholeFileReason.typeChange");
  return i18n.t("review:include.wholeFileReason.default");
}

/** The difference that starts on one of a row's lines in `hunkIndex`, if any. */
export function differenceStartingAt(
  differences: Difference[],
  hunkIndex: number,
  lineIndexes: number[],
): number {
  return differences.findIndex((d) => d.hunkIndex === hunkIndex && lineIndexes.includes(d.lineStart));
}
