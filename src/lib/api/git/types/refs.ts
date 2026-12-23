// Branches, reflog, stashes, and branch-delete outcomes — mirrors
// `src-tauri/src/git/types/refs.rs`.

import type { z } from "zod";
import type {
  branchDeleteOutcomeSchema,
  branchInfoSchema,
  branchSyncStateSchema,
  branchSyncStatusSchema,
  reflogEntrySchema,
  reflogListSchema,
  remoteTagEntrySchema,
  remoteTagListSchema,
  stashContextCommitSchema,
  stashEntrySchema,
  stashListSchema,
} from "@/lib/api/schemas/refs";

/** Kind of a branch entry / drag ref (a *local* or *remote-tracking* branch),
 * distinct from `RefKind` (which also covers tags/HEAD). Same const-object rule:
 * compare against `BranchKind.Local`, not `"local"`. */
export const BranchKind = {
  Local: "local",
  Remote: "remote",
} as const;
export type BranchKind = (typeof BranchKind)[keyof typeof BranchKind];

export type BranchInfo = z.infer<typeof branchInfoSchema>;

export type BranchSyncStatus = z.infer<typeof branchSyncStatusSchema>;

export type BranchSyncState = z.infer<typeof branchSyncStateSchema>;

export type ReflogEntry = z.infer<typeof reflogEntrySchema>;

/** The newest reflog entries; `truncated` when the limit cut the list short. */
export type ReflogList = z.infer<typeof reflogListSchema>;

/** The newest stashes (capped at 500); `truncated` when more exist. */
export type StashList = z.infer<typeof stashListSchema>;

export type StashEntry = z.infer<typeof stashEntrySchema>;

export type StashContextCommit = z.infer<typeof stashContextCommitSchema>;

/** Result of deleting a local branch (`delete_branch`,
 * `delete_branch_with_worktree`). `warning` is a complete sentence about what
 * was left behind when the ref was deleted but a cleanup step after it failed. */
export type BranchDeleteOutcome = z.infer<typeof branchDeleteOutcomeSchema>;

/** One tag ref advertised by a remote (`git ls-remote --tags`). */
export type RemoteTagEntry = z.infer<typeof remoteTagEntrySchema>;

/** Bounded snapshot of tags advertised by a remote's fetch endpoint. */
export type RemoteTagList = z.infer<typeof remoteTagListSchema>;
