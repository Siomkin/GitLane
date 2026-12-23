// Working-tree status + advanced repo state — mirrors
// `src-tauri/src/git/types/status.rs`.

import type { z } from "zod";
import type {
  advancedRepoStateSchema,
  fileAdvancedStateSchema,
  fileChangeSchema,
  fileStatusSchema,
  lfsStateSchema,
  sparseCheckoutStateSchema,
  submoduleStateSchema,
  workingChangesSchema,
} from "@/lib/api/schemas/status";

/** One-letter git status code emitted by the Rust layer (status.rs). "C" is
 * Copy detection (tree diffs only); Conflicted is its own letter "X" — git's
 * vocabulary overloads "C" between Copied and Conflicted, so the backend gives
 * the conflicted bucket (a separate array on WorkingChanges) a distinct code. */
export type FileStatus = z.infer<typeof fileStatusSchema>;

export type FileAdvancedState = z.infer<typeof fileAdvancedStateSchema>;

export type FileChange = z.infer<typeof fileChangeSchema>;

export type SubmoduleState = z.infer<typeof submoduleStateSchema>;

export type LfsState = z.infer<typeof lfsStateSchema>;

export type SparseCheckoutState = z.infer<typeof sparseCheckoutStateSchema>;

export type AdvancedRepoState = z.infer<typeof advancedRepoStateSchema>;

export type WorkingChanges = z.infer<typeof workingChangesSchema>;
