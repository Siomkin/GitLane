// Runtime schemas for the destructive-operation previews, their leases, and the
// index-lock probe — mirrors `src-tauri/src/git/types/preview.rs`.

import { z } from "zod";

export const destructivePreviewSchema = z.object({
  summary: z.string(),
  details: z.array(z.string()),
  warnings: z.array(z.string()),
});

export const resetPreviewSchema = destructivePreviewSchema.extend({
  /** Exact commit the reset will move to — never a symbolic name that can move. */
  targetOid: z.string(),
  /** Tip of the source branch/HEAD observed by the preview. */
  expectedSourceOid: z.string().nullable(),
  /** Opaque repository/HEAD/index/worktree fingerprint. Present only for hard. */
  expectedState: z.string().nullable(),
  /** Symbolic branch observed with the hard-reset lease, or null when detached. */
  expectedHeadBranch: z.string().nullable(),
  /** HEAD commit observed with the hard-reset lease, or null when unborn. */
  expectedHeadOid: z.string().nullable(),
});

export const forcePushRouteLeaseSchema = z.object({
  /** Push route resolved with Git's pushRemote / pushDefault precedence. */
  remote: z.string(),
  /** Fully-qualified server-side destination, e.g. refs/heads/main. */
  destinationRef: z.string(),
  /** Full oid observed in the destination's local tracking ref; null means the
   * preview requires that destination to remain absent. */
  destinationOid: z.string().nullable(),
  /** Opaque fingerprint of the previewed single effective push endpoint. */
  pushEndpointToken: z.string(),
});

export const forcePushPreviewSchema = destructivePreviewSchema
  .extend(forcePushRouteLeaseSchema.shape)
  .extend({
    /** Full local branch object shown by the confirmation and used as the push
     * source. */
    expectedOid: z.string(),
  });

export const deleteBranchPreviewSchema = destructivePreviewSchema.extend({
  /** Full object id of the exact refs/heads/<branch> value previewed. */
  expectedOid: z.string(),
  /** Commits ahead of HEAD the delete strands (`<short> <subject>`, at most 8
   * then "…"); also listed in `details`. Empty when nothing is ahead. */
  unmergedCommits: z.array(z.string()),
});

export const discardFilePreviewSchema = destructivePreviewSchema.extend({
  /** Opaque backend fingerprint of the exact HEAD/index/worktree state shown
   * by the confirmation. Required again by the destructive write. */
  expectedState: z.string(),
});

export const discardAllPreviewSchema = destructivePreviewSchema.extend({
  /** Opaque backend fingerprint of the exact repository, HEAD, index, and
   * affected worktree leaves shown by the confirmation. */
  expectedState: z.string(),
  /** Symbolic branch observed by the preview, or null for detached HEAD. An
   * unborn repository still has a branch while its commit OID remains null. */
  expectedHeadBranch: z.string().nullable(),
  /** Commit observed by the preview, or null for an unborn repository. */
  expectedHeadOid: z.string().nullable(),
});

export const indexLockStatusSchema = z.object({
  present: z.boolean(),
  /** True only when the lock looks orphaned (old mtime, no openers). */
  stale: z.boolean(),
  /** Short human reason — shown when recovery is refused. */
  detail: z.string(),
});

export const mergePreviewFileSchema = z.object({
  path: z.string(),
  /** Conflict regions in the merged text; 0 for a non-text conflict (binary,
   * modify/delete). */
  regions: z.number(),
});

export const mergeConflictPreviewSchema = z.object({
  /** False when git could not run the dry run, or config means its answer would
   * not match the merge. `conflicts` is then empty without meaning a clean merge. */
  available: z.boolean(),
  oursOid: z.string(),
  theirsOid: z.string(),
  /** Commits on `theirs` that `ours` does not have yet. */
  behindCount: z.number(),
  conflicts: z.array(mergePreviewFileSchema),
  /** True when more files conflict than `conflicts` lists. */
  truncated: z.boolean(),
});
