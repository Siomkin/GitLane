# Tasks

## 1. Rust Core (Git Write Layer)

- [ ] 1.1 Update `src-tauri/src/git/write/history/rebase.rs` so rebasing a local branch checked out in another registered non-bare, non-prunable worktree validates no active rebase/bisect claim and `ensure_expected_head(&owner.path, Some(source), Some(expected_source_oid))`, then runs `git rebase <onto_oid>` in `&owner.path` under `lock_index_writes(repo)` and `lock_identity_config(repo)`; add unit tests in `src-tauri/src/git/write/tests/history/rebase.rs` covering linked-worktree rebase, dirty refusal, and active-operation refusal (`cd src-tauri && cargo test history::rebase`).
- [ ] 1.2 Add `rebase_worktree` and `fast_forward_worktree` in `src-tauri/src/git/write/worktrees/` (mirroring `create_branch_in_worktree` validation for registered non-bare, non-prunable detached worktrees, `expected_head_oid`, no active operation, and `commondir` index locking); add unit tests in `src-tauri/src/git/write/tests/worktrees.rs` covering detached rebase, detached fast-forward, stale HEAD rejection, unregistered path rejection, and conflict pause (`cd src-tauri && cargo test worktrees`).

## 2. IPC Commands, Handler Registration & Remote Dispatch

- [ ] 2.1 Expose `#[tauri::command] pub async fn rebase_worktree` and `fast_forward_worktree` (wrapped in `blocking(move || ...)`) in `src-tauri/src/commands/worktrees.rs`, register both in `generate_handler!` in `src-tauri/src/lib.rs`, and wire both into remote-capable dispatch in `src-tauri/src/agent/dispatch.rs`; verify registration and remote-split tests pass (`cd src-tauri && cargo test registration_tests`).
- [ ] 2.2 Add typed `rebaseWorktree` and `fastForwardWorktree` wrappers in `src/lib/api/git/worktrees.ts` (re-exported via `src/lib/api/index.ts`) and add IPC wrapper unit tests in `src/lib/api/git/worktrees.test.ts` (`bun run test src/lib/api/git/worktrees.test.ts`).

## 3. Drag-and-Drop Model & Affordances

- [ ] 3.1 Extend `BranchDragRef` in `src/lib/graphActions.ts` with a `{ kind: "worktree"; path: string; name: string; headOid: string }` variant, update `buildGraphActionSpecs` to return Fast-forward (when `ff.sourceToTarget`) and Rebase for detached worktree sources, and update `branchDropAllows` in `src/lib/branchDragTargets.ts`; add unit tests covering detached worktree drop policy and self-commit filtering (`bun run test src/lib/graphActions src/lib/branchDragTargets`).
- [ ] 3.2 Wire pointer-drag initiation onto `WorktreePill.tsx`, `DetachedHeadPill.tsx`, and `WorktreeRow.tsx` (branch-backed rows drag as `BranchKind.Local`; detached rows drag as `"worktree"`; bare/prunable rows stay non-draggable) and add component tests (`bun run test WorktreePill WorktreeRow DetachedHeadPill`).

## 4. Store Actions, ActionMenu Split & Cross-Worktree Conflict Dialog

- [ ] 4.1 Add `rebaseWorktree` and `fastForwardWorktree` actions in `src/store/repoWriteActions/` (and `src/store/repoTypes/writeActions.ts`), plus cross-worktree conflict handling for both detached worktree rebases and branch-backed rebases executed in another worktree (refreshing the active tab and opening the conflict prompt when `api.operationState(targetWorktreePath)` reports an active rebase, while routing active detached worktree conflicts through `runMaybeConflict`); add store tests (`bun run test src/store/repoWriteActions`).
- [ ] 4.2 Add `worktreeConflictDialog` state in `src/store/ui/` and a `ModalFrame`-based conflict dialog naming the paused worktree with **Open worktree**, **Open in new tab**, and **Stay here** actions, plus i18n strings in `src/locales/`; add unit tests verifying all three actions (`bun run test`).
- [ ] 4.3 Extract drop-item/handler assembly out of `src/components/chrome/overlays/menus/ActionMenu.tsx` into `src/components/chrome/overlays/menus/action-menu/` (keeping `ActionMenu.tsx` well below the 400-line ceiling), unlock **Rebase** for branches held in another non-bare, non-prunable worktree, support detached worktree drops (including `canFastForward` probing against `headOid`), and update `rebaseConfirm.ts` to name the owning worktree and omit the checkout step; add tests covering both branch-backed and detached worktree drops (`bun run test ActionMenu rebaseConfirm`).

## 5. Verification

- [ ] 5.1 Run frontend gates: `bun check`, `bunx tsc --noEmit`, `bun run lint`, `bun run test`, `bun run build`, `bun run sizes`, and `bun run cycles`.
- [ ] 5.2 Run Rust gates: `(cd src-tauri && cargo check)`, `(cd src-tauri && cargo fmt --all -- --check)`, `(cd src-tauri && cargo clippy --all-targets --all-features -- -D warnings)`, `(cd src-tauri && cargo clippy --all-targets --no-default-features --features agent -- -D warnings)`, and `(cd src-tauri && cargo test)`.
- [ ] 5.3 Manually exercise in `bun run tauri dev` on a fixture repo with a linked branch worktree and a detached worktree: drag each onto `latest` to rebase (clean + conflict prompt with Open in new tab) and drag a detached worktree onto a descendant to fast-forward.
