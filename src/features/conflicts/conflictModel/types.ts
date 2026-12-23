// The shapes a conflicted file is modelled as: the regions it parses into,
// the decision each conflict region carries, and the rows the panes render.

export interface Token {
  v: string;
  cls: string;
}

/** A run of unconflicted context lines. */
export interface ContextRegion {
  kind: "ctx";
  lines: string[];
}

/** One conflict hunk: the two (optionally three, with diff3 base) sides. */
export interface ConflictRegion {
  kind: "cf";
  ours: string[];
  theirs: string[];
  /** diff3 common-ancestor lines, when the file uses `merge.conflictStyle=diff3`. */
  base: string[] | null;
  /** True when the hunk's markers were structurally incomplete — a missing
   * `=======` split or `>>>>>>>` close (truncated or nested markers). Such a hunk
   * cannot be safely reconstructed in-app, so it blocks staging until the user
   * fixes the file in their own editor. */
  malformed: boolean;
}

export type Region = ContextRegion | ConflictRegion;

/** How one hunk was resolved (`undefined` = still undecided). "custom" is text
 * typed in Result or rewritten by an agent. */
export type RegionDecision = "ours" | "theirs" | "both" | "custom";

/** The decisions that resolve a hunk in one click. */
export type WholeDecision = Exclude<RegionDecision, "custom">;

/** Exactly one in-progress resolution for one conflict hunk: a whole side (or
 * both), or custom (rewritten) text — never more than one, which is
 * structural instead of a reader-side precedence rule. Each variant also
 * carries the fingerprint of the hunk it was made against (GL-180): a choice
 * without a fingerprint cannot be invalidated when the hunk changes on disk,
 * so the two travel together. */
export type HunkChoice =
  | { kind: "whole"; decision: WholeDecision; print: string }
  | { kind: "custom"; lines: string[]; print: string };

/** One reconstructed line plus which side it came from ("a" = ours, "b" =
 * theirs), so the decided view can tint it. */
export interface ResolvedRow {
  line: string;
  /** "ai" for custom (rewritten) lines, which came from neither side. */
  side: "a" | "b" | "ai";
}
