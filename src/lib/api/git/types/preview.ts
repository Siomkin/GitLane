// Destructive-operation previews + leases — mirrors
// `src-tauri/src/git/types/preview.rs`.

import type { z } from "zod";
import type {
  deleteBranchPreviewSchema,
  destructivePreviewSchema,
  discardAllPreviewSchema,
  discardFilePreviewSchema,
  forcePushPreviewSchema,
  forcePushRouteLeaseSchema,
  indexLockStatusSchema,
  mergeConflictPreviewSchema,
  mergePreviewFileSchema,
  resetPreviewSchema,
} from "@/lib/api/schemas/preview";

export type DestructivePreview = z.infer<typeof destructivePreviewSchema>;

/** Reset impact plus the exact tips / optional hard-reset worktree lease. */
export type ResetPreview = z.infer<typeof resetPreviewSchema>;

export type ForcePushRouteLease = z.infer<typeof forcePushRouteLeaseSchema>;

export type ForcePushPreview = z.infer<typeof forcePushPreviewSchema>;

export type DeleteBranchPreview = z.infer<typeof deleteBranchPreviewSchema>;

export type DiscardFilePreview = z.infer<typeof discardFilePreviewSchema>;

export type DiscardAllPreview = z.infer<typeof discardAllPreviewSchema>;

/** Whether `.git/index.lock` is present and safe to remove (GL-335). */
export type IndexLockStatus = z.infer<typeof indexLockStatusSchema>;

/** Dry-run result of merging one commit into another. */
export type MergeConflictPreview = z.infer<typeof mergeConflictPreviewSchema>;

export type MergePreviewFile = z.infer<typeof mergePreviewFileSchema>;
