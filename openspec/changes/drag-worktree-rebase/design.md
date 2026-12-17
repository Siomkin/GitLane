# Design

## Context

See `proposal.md` for motivation and scope.

Today in GitLane:
- Branch drag-and-drop uses a pointer-gesture controller (`src/hooks/branchPointerDrag.ts`) and declarative `[data-branch-drop-target]` attributes (`src/lib/branchDragTargets.ts`) targeting local branches, remote-tracking refs, and commits.
- `ActionMenu.tsx` (350 lines — in the 201–400 look/split band) disables checkout-based ops (`merge-target`, `rebase-target`, `rebase-source`, `reset-*`) whenever the target branch is checked out in another worktree (`findOtherBranchWorktree`), while leaving `fast-forward-source` enabled because `src-tauri/src/git/write/history/fast_forward.rs` already delegates `git merge --ff-only` to `&owner.path`.
- `src-tauri/src/git/write/history/rebase.rs` runs `git rebase <onto_oid> <source>` in `repo` unconditionally, which fails if `source` is checked out in another worktree and cannot target a detached worktree at another path.
- `runMaybeConflict` in `src/store/repoWriteActions/shared.ts` detects conflicts by refreshing the *currently active* tab and checking `get().operation`.

## Goals / Non-Goals

**Goals:**
- Reuse the existing pointer drag controller and drop-target attributes for detached worktrees (`WorktreePill`, `DetachedHeadPill`, detached `WorktreeRow`) and branch-backed `WorktreeRow`s.
- Delegate branch-backed worktree rebases to the owning worktree inside `git::write::history::rebase` (mirroring `fast_forward.rs`).
- Add validated, remote-capable IPC commands for detached worktree rebase and fast-forward.
- Handle conflicts in another worktree cleanly without hijacking the active tab.
- Keep all touched files below the 400-line ceiling (`bun run sizes`).

**Non-Goals:**
- No new Tauri plugins or JS dependencies (`docs/tauri-plugin-decisions.md` unaffected).
- No graph layout changes (layout stays in Rust `git/graph.rs`).
- No Reset or Merge ops for detached worktrees or branches held elsewhere.

## Engine & Architecture Decisions

### 1. Write engine: real `git` CLI under `src-tauri/src/git/write/`
All mutations shell out to real `git` (never `libgit2`) under the existing `commondir`-keyed `index_lock::lock_index_writes(repo)` mutex and `identity::lock_identity_config(repo)` + `pinned_card_args(repo, SigningOperation::Commit)`:
- **Branch-backed rebase (`git::write::history::rebase`):** After verifying `ensure_commit_exists(repo, onto_oid)` and `ensure_expected_branch_tip(repo, source, expected_source_oid)`, check `worktrees::worktrees(repo)`:
  - If `source` is checked out in another non-bare, non-prunable worktree `owner`: verify `branch_claim` has no active rebase/bisect in progress, verify `ensure_expected_head(&owner.path, Some(source), Some(expected_source_oid))`, and run `run_commit_git_locked(&owner.path, &identity_args, &["rebase", onto_oid])`.
  - Otherwise keep existing behavior (`run_commit_git_locked(repo, &identity_args, &["rebase", onto_oid, source])`).
  - *Alternative considered:* Always using a separate `rebase_worktree` command for branch-backed worktrees too. Rejected because `RefPill` and `BranchContextMenu` already call `rebase_onto(repo, source, expected_source_oid, onto_oid)`; delegating inside `rebase.rs` mirrors `fast_forward.rs` and keeps one code path for branches.
- **Detached worktree rebase & fast-forward (`git::write::worktrees::rebase_worktree` / `fast_forward_worktree`):**
  - Mirror `create_branch_in_worktree` in `src-tauri/src/git/write/worktrees/lifecycle.rs`: resolve `worktree_path` against `worktrees(repo)` via `same_path`, reject bare/prunable/attached worktrees, acquire `lock_index_writes(repo)` (shared `commondir` lock), verify `ensure_commit_exists(repo, target_oid)` and `ensure_expected_head(worktree_path, None, Some(expected_head_oid))`, and reject if an operation (rebase/merge/bisect) is already active in `worktree_path`.
  - `rebase_worktree`: lock identity config, compute `pinned_card_args(repo, SigningOperation::Commit)`, and run `run_commit_git_locked(worktree_path, &identity_args, &["rebase", onto_oid])`.
  - `fast_forward_worktree`: run `run_git(worktree_path, &["merge", "--ff-only", target_oid])`.
  - *Alternative considered:* Overloading `rebase_onto` with an optional `worktree_path` param. Rejected because detached worktrees have no branch name and need strict detached-HEAD validation (`branch.is_none()`), whereas `rebase_onto` is branch-addressed.

### 2. Four-layer IPC contract + remote SSH classification
New commands land in lockstep across all four layers plus `agent/dispatch.rs`:
1. **Impl:** `src-tauri/src/git/write/history/rebase.rs` (branch-backed delegation) + `src-tauri/src/git/write/worktrees/` (`rebase_worktree`, `fast_forward_worktree`).
2. **Command + handler + remote dispatch:** `src-tauri/src/commands/worktrees.rs` (`#[tauri::command] pub async fn rebase_worktree`, `fast_forward_worktree`, wrapped in `blocking(move || ...)`), registered in `src-tauri/src/lib.rs` (`generate_handler!`), and classified as **remote-capable** in `src-tauri/src/agent/dispatch.rs`.
3. **Types:** Primitive `String` args/returns (no new complex serde structs needed; error strings flow through `CommandError`).
4. **TS API:** `src/lib/api/git/worktrees.ts` (`rebaseWorktree`, `fastForwardWorktree`) re-exported via `src/lib/api/index.ts`.

### 3. Frontend drag source model (`src/lib/graphActions.ts` & `src/lib/branchDragTargets.ts`)
- Extend `BranchDragRef` into a discriminated union:
  - `{ kind: BranchKind.Local | BranchKind.Remote; name: string }` (existing)
  - `{ kind: "worktree"; path: string; name: string; headOid: string }` (detached worktree)
- `branchDropAllows`: a `"worktree"` source is allowed on local branches, remote-tracking refs, and commits (never droppable *onto* another worktree). Dropping a detached worktree onto its own current `headOid` commit is allowed or no-op'd cleanly (prefer allowing or checking `target.sha !== source.headOid` for commit drops to avoid pointless self-drops).
- `WorktreeRow`:
  - If `wt.bare || wt.prunable`: not draggable.
  - If `wt.branch`: drag as `{ kind: BranchKind.Local, name: wt.branch }` (reuses the entire local-branch drag path).
  - If detached (`!wt.branch && wt.head`): drag as `{ kind: "worktree", path: wt.path, name: label, headOid: wt.head }`.
- `WorktreePill` and `DetachedHeadPill`: arm `beginBranchPointerDrag` with `{ kind: "worktree", path, name, headOid }` (`stopPropagation: true`, `droppable: false`).

### 4. Store, conflict handling & UI (`useRepo`, `useUi`, `ModalFrame`)
- **Stores:** Extend `useRepo` (`src/store/repoWriteActions/history.ts`) with `rebaseWorktree(worktreePath, worktreeName, expectedHeadOid, onto)` and `fastForwardWorktree(worktreePath, worktreeName, expectedHeadOid, target)`. No new Zustand store.
- **Cross-worktree conflict detection:**
  - Determine whether the target worktree is the *active* worktree (`isActiveWorktreePath(summary, targetWorktreePath)`).
  - If **active** (e.g. `DetachedHeadPill` or active `WorktreeRow`): run through existing `runMaybeConflict` so `ConflictWorkspace` opens directly in the current tab.
  - If **other worktree** (either detached `worktreePath` or branch-backed `owner.path`):
    - Before running rebase, check `api.operationState(targetWorktreePath)` (or let the backend refuse an already-active operation).
    - On rebase error: refresh the current tab (`refreshIfCurrent`), then probe `api.operationState(targetWorktreePath)`. If that worktree now has an active rebase operation, open a cross-worktree conflict dialog (using `ModalFrame` via `useUi` state, e.g. `worktreeConflictDialog: { path: string; name: string } | null`) offering **Open worktree** (`openWorktree(path)`), **Open in new tab** (`openWorktree(path, { newTab: true })`), and **Stay here** (dismiss). Otherwise rethrow the real git error to toast.
- **Confirmation (`rebaseConfirm.ts`):** Add optional `worktreeName?: string` to `RebaseConfirmRequest`. When set, include an `"In worktree"` fact and set `needsCheckout: false`.

### 5. Size-ceiling plan (`bun run sizes`)
- `ActionMenu.tsx` is currently **350 lines** (limit 400). Before adding detached-worktree and cross-worktree-rebase handling, extract the drop-item / handler assembly into `src/components/chrome/overlays/menus/action-menu/useActionMenuModel.ts` (or pure builder helpers in `action-menu/`) so `ActionMenu.tsx` drops well under 250 lines.
- `src/store/repoWriteActions/history.ts` is **265 lines** (limit 400). Keep the new worktree rebase/fast-forward actions compact, or place the cross-worktree conflict helper in `src/store/repoWriteActions/worktrees.ts` so `history.ts` stays comfortably under 320 lines.

## Risks / Trade-offs

- **[Risk] Remote SSH repos:** `worktree_path` on a remote SSH repo is a remote path, not a local path. → **Mitigation:** `rebase_worktree` and `fast_forward_worktree` are registered in `agent/dispatch.rs`, so `gitlane-agent` executes them on the remote host using the remote worktree path from `list_worktrees`, and `api.operationState(targetWorktreePath)` already routes through the remote agent when the repo is remote.
- **[Risk] Race condition if another process changes the worktree between menu open and confirm:** → **Mitigation:** Capture `expected_head_oid` (or `expected_source_oid`) before confirmation and verify under `lock_index_writes(repo)` before running `git`.
- **[Risk] Dirty worktree in another tab fails rebase:** → **Mitigation:** Git refuses with its standard dirty-worktree error; since `operationState(targetWorktreePath)` remains `null`, GitLane surfaces Git's error as a toast rather than misclassifying it as a conflict.
