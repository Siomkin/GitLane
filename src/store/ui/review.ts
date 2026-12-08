// The review workspace's user-chosen view preferences. Persisted, so the last
// choice survives remounts and app restarts — the workspace holds no view state
// of its own.

import type { DiffMode } from "@/lib/ui";
import type { SliceSet } from "./slice";
import { persistedKeys } from "./slice";

/** Restored preferences are user-editable JSON on disk: a corrupt or
 * hand-edited value must degrade to the default layout rather than break
 * launch. */
export function sanitizeDiffMode(value: unknown): DiffMode {
  return value === "split" ? "split" : "unified";
}

export interface ReviewSlice {
  /** How a file diff renders: one unified column or old/new side by side.
   * Global, persisted — every file and every session picks up the last choice. */
  diffMode: DiffMode;
  setDiffMode: (mode: DiffMode) => void;
}

export const persistedReview = (s: ReviewSlice) => persistedKeys(s, ["diffMode"]);

export function createReviewSlice(set: SliceSet<ReviewSlice>): ReviewSlice {
  return {
    diffMode: "unified",

    setDiffMode: (mode) => set((s) => (s.diffMode === mode ? s : { diffMode: mode })),
  };
}
