// Runtime schemas for `list_worktrees`, `worktree_dirty_state`, and
// `preview_remove_worktree` — mirrors `src-tauri/src/git/types/worktree.rs`.

import { z } from "zod";
import { destructivePreviewSchema } from "./preview";

export const worktreeInfoSchema = z.object({
  name: z.string(),
  path: z.string(),
  branch: z.string().nullable(),
  /** Commit oid the worktree's HEAD points at, or null for a bare entry — how a
   * detached worktree (no branch) is located in the graph. Optional for
   * backward-compatible fixtures; the backend always sends it. */
  head: z.string().nullish(),
  isMain: z.boolean(),
  /** Bare repository (no working tree) — can't be a handoff destination. */
  bare: z.boolean(),
  /** Prunable — the worktree's directory is gone/stale; not a usable checkout
   * target. */
  prunable: z.boolean(),
  /** Locked (`git worktree lock`) — removal needs `--force --force`. */
  locked: z.boolean(),
});

export const worktreeDirtyStateSchema = z.object({
  /** Changed tracked files — destroyed by a forced remove, with no reflog. */
  modified: z.number(),
  /** Untracked files, counted individually (`--untracked-files=all`). */
  untracked: z.number(),
  /** Ignored entries, counted with directories COLLAPSED (`node_modules/` is
   * one). Git deletes these on an unforced removal, so they never make a
   * worktree dirty — but a local `.env` is ignored too, so a removal says they
   * are going rather than letting them vanish unmentioned. */
  ignored: z.number(),
});

export const removeWorktreePreviewSchema = destructivePreviewSchema.extend({
  /** Opaque fingerprint of registration, directory identity, branch/HEAD, and
   * porcelain dirty path+status. Required again by the destructive write. */
  expectedState: z.string(),
  /** True when the server will derive `--force` / `-f -f` after the lease matches. */
  requiresForce: z.boolean(),
  locked: z.boolean(),
  branch: z.string().nullable(),
  headOid: z.string().nullable(),
  dirty: worktreeDirtyStateSchema,
});
