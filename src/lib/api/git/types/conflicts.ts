// In-progress operations + conflicted files — mirrors
// `src-tauri/src/git/types/conflicts.rs`.

import type { z } from "zod";
import type {
  conflictFileContentSchema,
  conflictFileSchema,
  operationAdvisorySchema,
  operationKindSchema,
  operationStatusSchema,
} from "@/lib/api/schemas/conflicts";

/** The active in-progress operation that can stop on conflicts. "none" when the
 * repo is clean / no operation is underway. "carry" is GitLane's worktree-handoff
 * carry (GL-74) — a stash re-apply left conflicts with no git sequencer state. */
export type OperationKind = z.infer<typeof operationKindSchema>;

/** Non-drivable in-progress git state surfaced as a read-only banner (GitLane
 * can't continue/abort these in-app): `git am` or bisect. "" when the repo is
 * clean or in a drivable operation. */
export type OperationAdvisory = z.infer<typeof operationAdvisorySchema>;

/** One conflicted (unmerged) path. */
export type ConflictFile = z.infer<typeof conflictFileSchema>;

/** The in-progress operation + its outstanding conflicts (see Rust
 * `git::conflicts::operation_status`). */
export type OperationStatus = z.infer<typeof operationStatusSchema>;

/** Raw conflicted content of one text file (with git's merge markers). */
export type ConflictFileContent = z.infer<typeof conflictFileContentSchema>;
