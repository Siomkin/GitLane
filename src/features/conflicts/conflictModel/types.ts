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

/** How one hunk was resolved (`undefined` = still undecided). "lines" is a pick
 * of single lines, "custom" is text typed in Result or rewritten by an agent. */
export type RegionDecision = "ours" | "theirs" | "both" | "lines" | "custom";

/** The decisions that resolve a hunk in one click. */
export type WholeDecision = Exclude<RegionDecision, "lines" | "custom">;

/** Why GitLane settled a hunk itself: both sides differ only in layout, or one
 * side only changed layout. */
export type AutoRule = "same" | "reformat";

/** Exactly one in-progress resolution for one conflict hunk: a whole side (or
 * both), picked lines, or custom (rewritten) text — never more than one, which is
 * structural instead of a reader-side precedence rule. Each variant also
 * carries the fingerprint of the hunk it was made against (GL-180): a choice
 * without a fingerprint cannot be invalidated when the hunk changes on disk,
 * so the two travel together. */
export type HunkChoice =
  /** `auto` marks a choice GitLane made; any decision of the user's replaces it. */
  | { kind: "whole"; decision: WholeDecision; print: string; auto?: AutoRule }
  /** Never empty, and never exactly a whole side: those are the other states. */
  | { kind: "lines"; selection: LineSelection; print: string }
  | { kind: "custom"; lines: string[]; print: string };

/** Line picks for one hunk in "Side by side": a set of `a:<i>` (ours line i) /
 * `b:<i>` (theirs line i) keys. */
export type LineSelection = Set<string>;

/** One reconstructed line plus which side it came from ("a" = ours, "b" =
 * theirs), so the decided view can tint it. */
export interface ResolvedRow {
  line: string;
  /** "ai" for custom (rewritten) lines, which came from neither side. */
  side: "a" | "b" | "ai";
}

/** One row in the A (ours) or B (theirs) pane of the line editor. */
export interface PaneRow {
  no: number;
  tokens: Token[];
  /** True for a selectable conflict line; false for surrounding context. */
  conflict: boolean;
  picked: boolean;
  side: "a" | "b";
  regionIdx: number;
  lineIdx: number;
  /** First line of this hunk's side — anchors the whole-block toggle. */
  blockFirst: boolean;
  blockAll: boolean;
  blockSome: boolean;
}

/** One row in the Output (merged result) pane. */
export type OutputRow =
  | {
      kind: "placeholder";
      conflictNo: number;
      regionIdx: number;
      /** A custom resolution that deliberately keeps nothing — decided, not
       * waiting for picks. */
      dropped?: boolean;
    }
  | {
      kind: "line";
      no: number;
      /** Source text for this row — do not reconstruct from `tokens`.
       * `tokenize("")` inserts a spacer glyph for layout; round-tripping that
       * into the Output editor turns a blank line into a space and jumps the
       * caret to EOF on the next keystroke. */
      text: string;
      tokens: Token[];
      side: "a" | "b" | "ai";
      regionIdx: number;
      lineIdx: number;
      /** Picked conflict lines can be removed; context lines cannot. */
      removable: boolean;
    };

export interface LineEditor {
  aRows: PaneRow[];
  bRows: PaneRow[];
  outRows: OutputRow[];
  /** Aggregate selection state for the pane "Accept all" headers. */
  aAll: boolean;
  aSome: boolean;
  bAll: boolean;
  bSome: boolean;
}
