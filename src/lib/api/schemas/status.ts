// Runtime schemas for `working_changes` and the `FileChange[]` reads
// (`commit_files`, `diff_range`, `selection_diff`) — mirrors `src-tauri/src/git/types/status.rs`.

import { z } from "zod";
import { emptyAdvancedState } from "@/lib/advancedRepoState";

export const fileStatusSchema = z.enum(["M", "A", "D", "R", "C", "T", "U", "X"]);

export const fileAdvancedStateSchema = z.object({
  kind: z.enum(["submodule", "sparse"]),
  message: z.string(),
});

export const fileChangeSchema = z.object({
  path: z.string(),
  status: fileStatusSchema,
  add: z.number(),
  del: z.number(),
  /** True when git treats the change as binary (no line stats); lets file lists
   * mark it as binary instead of showing a misleading "+0 −0". */
  binary: z.boolean(),
  /** `add` is a lower bound because a large untracked text file was counted
   * only through the backend's bounded probe. Absent means the count is exact. */
  lineCountTruncated: z.boolean().optional(),
  /** For a rename ("R") or copy ("C"), the file's previous (old-side) path — the
   * rename/copy source. For a rename it is the *staging* counterpart: a worktree
   * rename shows as one "R" naming only the new path, so staging/unstaging it must
   * act on both `previousPath` and `path` together, else the old path's deletion
   * is left behind (GL-127). For a copy the source is unchanged, so it's carried
   * for display only and never staged alongside. Absent for every other change. */
  previousPath: z.string().optional(),
  advanced: fileAdvancedStateSchema.optional(),
  /** Counts against HEAD, on the unstaged entry of a file that is also staged.
   * The two sides can't be summed: a line staged and then edited again is in both. */
  headCounts: z.object({ add: z.number(), del: z.number(), binary: z.boolean() }).optional(),
});

export const submoduleStateSchema = z.object({
  path: z.string(),
  name: z.string(),
  status: z.string(),
  details: z.array(z.string()),
  dirty: z.boolean(),
  initialized: z.boolean(),
});

export const lfsStateSchema = z.object({
  detected: z.boolean(),
  installed: z.boolean().nullable(),
  issues: z.array(z.string()),
});

export const sparseCheckoutStateSchema = z.object({
  enabled: z.boolean(),
  patterns: z.array(z.string()),
  /** True when `patterns` was capped and is a prefix of a longer sparse-checkout
   * file. A non-match against a truncated list is inconclusive (a later, unsent
   * pattern may include the path), so write guards must not block on it. */
  truncated: z.boolean(),
});

export const advancedRepoStateSchema = z.object({
  submodules: z.array(submoduleStateSchema),
  lfs: lfsStateSchema,
  sparseCheckout: sparseCheckoutStateSchema,
});

export const workingChangesSchema = z.object({
  staged: z.array(fileChangeSchema),
  unstaged: z.array(fileChangeSchema),
  /** Unmerged (conflicted) paths, kept out of staged/unstaged so the ordinary
   * stage view can't apply normal staging to a file git considers unresolved —
   * surfaced separately so they stay visible even when the owning operation
   * isn't detected. */
  // The backend always sends `conflicted`, but default it so a malformed/legacy
  // payload still normalizes to [] (the long-standing defensive contract) rather
  // than throwing — every consumer can keep relying on the field being present.
  conflicted: z.array(fileChangeSchema).default([]),
  /** Advanced repo state (submodules, LFS, sparse-checkout). Always present —
   * the Rust `WorkingChanges` sends it on every read. */
  // Always sent by the backend; defaulted (like `conflicted`) so a malformed or
  // legacy payload still normalizes to an empty advanced state rather than
  // throwing, while the parsed type stays non-optional.
  advanced: advancedRepoStateSchema.default(emptyAdvancedState),
});
