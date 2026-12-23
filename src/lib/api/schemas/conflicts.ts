// Runtime schemas for `operation_status` and `conflict_file` — mirrors
// `src-tauri/src/git/types/conflicts.rs`.

import { z } from "zod";

export const operationKindSchema = z.enum(["merge", "rebase", "cherry-pick", "revert", "carry", "unmerged", "none"]);

export const operationAdvisorySchema = z.enum(["apply-mailbox", "bisect", ""]);

export const conflictFileSchema = z.object({
  path: z.string(),
  /** "text" (line-mergeable), "binary", or "deleted" (one side removed it). */
  kind: z.enum(["text", "binary", "deleted"]),
  /** For "deleted", the side that removed the file — "both" when a DD conflict
   * (e.g. rename/rename) left no side with a version; else "". */
  deletedSide: z.enum(["ours", "theirs", "both", ""]),
});

export const operationStatusSchema = z.object({
  kind: operationKindSchema,
  /** True when the operation supports skipping the current commit. */
  canSkip: z.boolean(),
  conflicts: z.array(conflictFileSchema),
  /** A non-drivable in-progress state (git am / bisect) shown as a read-only
   * banner, independent of the drivable `kind`. */
  advisory: operationAdvisorySchema,
});

export const conflictFileContentSchema = z.object({
  path: z.string(),
  content: z.string(),
  /** No line-mergeable content (binary, or `tooLarge`): whole-file choice only. */
  binary: z.boolean(),
  /** Past the 8 MiB worktree read cap; always comes with `binary: true`. */
  tooLarge: z.boolean(),
  /** Common ancestor (index stage 1); null for add/add, an unusable ancestor,
   * a staged file, or an older remote agent. */
  // An older remote agent omits the stages.
  base: z.string().nullable().default(null),
  /** Our version (index stage 2); null once staged or from an older agent. */
  ours: z.string().nullable().default(null),
  /** Their version (index stage 3); null once staged or from an older agent. */
  theirs: z.string().nullable().default(null),
});
