// Linked-worktree info + removal previews — mirrors
// `src-tauri/src/git/types/worktree.rs`.

import type { z } from "zod";
import type {
  removeWorktreePreviewSchema,
  worktreeDirtyStateSchema,
  worktreeInfoSchema,
} from "@/lib/api/schemas/worktree";

/** Shared Linked Worktree Removal preview + Worktree Removal Lease (GL-303). */
export type RemoveWorktreePreview = z.infer<typeof removeWorktreePreviewSchema>;

export type WorktreeInfo = z.infer<typeof worktreeInfoSchema>;

/** Uncommitted work in a linked worktree, probed on demand before a removal
 * (GL-296). Not part of `WorktreeInfo` — see `api.worktreeDirtyState`. */
export type WorktreeDirtyState = z.infer<typeof worktreeDirtyStateSchema>;
