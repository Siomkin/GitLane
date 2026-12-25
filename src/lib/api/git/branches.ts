// Branch lifecycle and the history grafts that run against a checked-out
// branch: checkout, create, delete, rename, upstream, merge, fast-forward,
// rebase, reset, cherry-pick, revert. Mirrors `commands/branches.rs`.

import { invoke } from "@/lib/api/invoke";
import {
  branchDeleteOutcomeSchema,
  mergeConflictPreviewSchema,
  mergeHistorySchema,
  mergeHistoryStepOutcomeSchema,
  mergeHistoryStepRequestSchema,
  resetToRequestSchema,
} from "@/lib/api/schemas";
import { parse } from "@/lib/api/validate";
import { z } from "zod";
import type { MergeConflictPreview, MergeHistory, MergeHistoryStepOutcome, MergeHistoryStepRequest, ResetToRequest } from "./types";

export const branchesApi = {
  /** Switch to a branch, or detach at a revision. Resolves to the redacted
   * hook/warning output git produced (git itself runs quiet); empty when none. */
  checkout: async (path: string, target: string, detached = false) =>
    parse(z.string(), await invoke("checkout", { path, target, detached }), "checkout"),

  /** Check out the local counterpart of `remote/branch`, creating it with
   * tracking or safely fast-forwarding the existing local branch. Resolves to
   * the redacted hook/warning output (empty when none). */
  checkoutRemoteBranch: async (path: string, remote: string, branch: string) =>
    parse(
      z.string(),
      await invoke("checkout_remote_branch", { path, remote, branch }),
      "checkout_remote_branch",
    ),

  /** Create a branch at `startPoint` (the ref the user picked, so a
   * same-named remote-tracking start point keeps git's automatic upstream
   * setup; a differently-named start is unpublished), pinned to the
   * `expectedOid` the user saw. */
  createBranch: async (path: string, name: string, startPoint: string, expectedOid: string) =>
    parse(
      z.string(),
      await invoke("create_branch", { path, name, startPoint, expectedOid }),
      "create_branch",
    ),

  deleteBranch: async (path: string, name: string, expectedOid: string, force = false) =>
    parse(
      branchDeleteOutcomeSchema,
      await invoke("delete_branch", { path, name, expectedOid, force }),
      "delete_branch",
    ),

  renameBranch: async (path: string, oldName: string, newName: string) =>
    parse(
      z.string(),
      await invoke("rename_branch", { path, old: oldName, new: newName }),
      "rename_branch",
    ),

  /** Point `branch`'s upstream at the remote-tracking ref `upstream` (e.g.
   * "origin/main"). The ref must already exist. */
  setUpstream: async (path: string, branch: string, upstream: string) =>
    parse(z.string(), await invoke("set_upstream", { path, branch, upstream }), "set_upstream"),

  mergeBranch: async (
    path: string,
    source: string,
    expectedSourceOid: string,
    destination: string | null,
    expectedDestinationOid: string,
  ) =>
    parse(
      z.string(),
      await invoke("merge_branch", {
        path,
        source,
        expectedSourceOid,
        destination,
        expectedDestinationOid,
      }),
      "merge_branch",
    ),

  /** Fast-forward the explicit branch from its expected oid to a captured
   * target oid. Rust chooses the live checked-out/non-checked-out mechanism. */
  fastForwardBranch: async (
    path: string,
    branch: string,
    expectedBranchOid: string,
    targetOid: string,
  ) =>
    parse(
      z.string(),
      await invoke("fast_forward_branch", { path, branch, expectedBranchOid, targetOid }),
      "fast_forward_branch",
    ),

  /** Rebase the explicit `source` branch/revision onto `onto`; the backend
   * carries both operands through one git process instead of trusting HEAD. */
  rebaseOnto: async (
    path: string,
    source: string,
    expectedSourceOid: string,
    ontoOid: string,
    expectedWorktreePath?: string | null,
  ) =>
    parse(
      z.string(),
      await invoke("rebase_onto", {
        path,
        source,
        expectedSourceOid,
        ontoOid,
        expectedWorktreePath: expectedWorktreePath ?? null,
      }),
      "rebase_onto",
    ),

  resetTo: async (path: string, request: ResetToRequest) => {
    parse(resetToRequestSchema, request, "reset_to");
    return parse(z.string(), await invoke("reset_to", { path, request }), "reset_to");
  },

  /** Cherry-pick several commits in one atomic `git cherry-pick A B C…`. */
  cherryPickMany: async (
    path: string,
    expectedBranch: string | null,
    expectedOid: string,
    commits: string[],
  ) =>
    parse(
      z.string(),
      await invoke("cherry_pick_many", { path, expectedBranch, expectedOid, commits }),
      "cherry_pick_many",
    ),

  /** Revert several commits in one atomic `git revert --no-edit A B…`. */
  revertMany: async (
    path: string,
    expectedBranch: string | null,
    expectedOid: string,
    commits: string[],
  ) =>
    parse(
      z.string(),
      await invoke("revert_many", { path, expectedBranch, expectedOid, commits }),
      "revert_many",
    ),

  /** Dry-run a merge of `theirs` into `ours`. Changes nothing in the repository. */
  previewMergeConflicts: async (
    path: string,
    ours: string,
    theirs: string,
  ): Promise<MergeConflictPreview> =>
    parse(
      mergeConflictPreviewSchema,
      await invoke("preview_merge_conflicts", { path, ours, theirs }),
      "preview_merge_conflicts",
    ),

  /** Read the current branch's reflog-backed local merge history and cursor. */
  listMergeHistory: async (path: string, limit?: number): Promise<MergeHistory> =>
    parse(
      mergeHistorySchema,
      await invoke("list_merge_history", { path, limit: limit ?? null }),
      "list_merge_history",
    ),

  /** Execute a guarded clean adjacent Back/Forward merge history step. */
  stepMergeHistory: async (
    path: string,
    request: MergeHistoryStepRequest,
  ): Promise<MergeHistoryStepOutcome> => {
    parse(mergeHistoryStepRequestSchema, request, "step_merge_history");
    return parse(
      mergeHistoryStepOutcomeSchema,
      await invoke("step_merge_history", { path, request }),
      "step_merge_history",
    );
  },
};
