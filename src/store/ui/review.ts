// The review workspace's user-chosen view preferences. Persisted, so the last
// choice survives remounts and app restarts — the workspace holds no view state
// of its own.

import { type DiffMode, DiffWhitespace, SelectionViewMode } from "@/lib/ui";
import type { SliceSet } from "./slice";
import { persistedKeys } from "./slice";

/** Restored preferences are user-editable JSON on disk: a corrupt or
 * hand-edited value must degrade to the default layout rather than break
 * launch. */
export function sanitizeDiffMode(value: unknown): DiffMode {
  return value === "split" ? "split" : "unified";
}

export function sanitizeSelectionView(value: unknown): SelectionViewMode {
  return value === SelectionViewMode.Merged
    ? SelectionViewMode.Merged
    : SelectionViewMode.Range;
}

const VALID_DIFF_WHITESPACE = new Set<string>(Object.values(DiffWhitespace));

export function sanitizeDiffWhitespace(value: unknown): DiffWhitespace {
  return typeof value === "string" && VALID_DIFF_WHITESPACE.has(value)
    ? (value as DiffWhitespace)
    : DiffWhitespace.None;
}

export function sanitizeDiffWholeFile(value: unknown): boolean {
  return value === true;
}

export interface ReviewSlice {
  /** How a file diff renders: one unified column or old/new side by side.
   * Global, persisted — every file and every session picks up the last choice. */
  diffMode: DiffMode;
  setDiffMode: (mode: DiffMode) => void;
  /** Whitespace-filtering mode applied across local single-file diffs.
   * Global, persisted — survives view switches, repo switches, and restarts. */
  diffWhitespace: DiffWhitespace;
  setDiffWhitespace: (mode: DiffWhitespace) => void;
  /** Whether single-file diffs render the full file unfolded (`true`) or 3-line
   * change hunks (`false`, default). Global, persisted — survives file switches,
   * repo switches, and restarts. */
  diffWholeFile: boolean;
  setDiffWholeFile: (wholeFile: boolean) => void;
  /** Which inspector a two-commit selection shows (issue #692): the accumulated
   * range between them (`Range`, default) or the picked commits' net merged diff
   * (`Merged`). Persisted so the user's choice carries across selections and app
   * restarts. Three or more commits ignore it and always show merged (#881). */
  selectionView: SelectionViewMode;
  setSelectionView: (mode: SelectionViewMode) => void;
}

export const persistedReview = (s: ReviewSlice) =>
  persistedKeys(s, ["diffMode", "diffWhitespace", "diffWholeFile", "selectionView"]);

export function createReviewSlice(set: SliceSet<ReviewSlice>): ReviewSlice {
  return {
    diffMode: "unified",
    diffWhitespace: DiffWhitespace.None,
    diffWholeFile: false,
    selectionView: SelectionViewMode.Range,

    setDiffMode: (mode) => set((s) => (s.diffMode === mode ? s : { diffMode: mode })),
    setDiffWhitespace: (mode) => {
      const next = sanitizeDiffWhitespace(mode);
      set((s) => (s.diffWhitespace === next ? s : { diffWhitespace: next }));
    },
    setDiffWholeFile: (wholeFile) => {
      const next = sanitizeDiffWholeFile(wholeFile);
      set((s) => (s.diffWholeFile === next ? s : { diffWholeFile: next }));
    },
    setSelectionView: (mode) =>
      set((s) => (s.selectionView === mode ? s : { selectionView: mode })),
  };
}
