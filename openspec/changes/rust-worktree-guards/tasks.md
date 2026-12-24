# Tasks

## 1. Shared worktree lookups

- [x] 1.1 Add `git/write/worktrees/lookup.rs` with `registered_worktree`, `usable_worktree` and `detached_worktree_at`, returning `Result<WorktreeInfo, WriteError>` with the current messages, and re-export them `pub(super)` from `worktrees.rs`. Verify with tests for unregistered, missing-directory, branch-checked-out and moved-HEAD worktrees, each asserting the variant and exact text.
- [x] 1.2 Use `detached_worktree_at` in `worktrees/ops.rs::validate_detached_worktree` and in `create_branch_in_worktree`. Keep the active-operation and `ensure_expected_head` checks where they are. Verify with `cargo test worktrees`.
- [x] 1.3 Use `usable_worktree` in `history/rebase.rs`, keeping the active-operation check before the branch check. Verify with `cargo test rebase`.
- [x] 1.4 Use `registered_worktree` in `ensure_worktree_has_branch` and in `worktree_removal_lease.rs`, where a failed lookup still becomes `CaptureFailure::Stale` with the same final message. Verify with `cargo test worktree_lease`.

## 2. Typed stale errors

- [x] 2.1 Type the remaining failures in `worktrees/lifecycle.rs`, `worktrees/ops.rs` and `history/rebase.rs` with `WriteError::stale`, and return `WriteError` from `create_branch_in_worktree`, `rebase_worktree`, `fast_forward_worktree` and `rebase`. Leave `delete_branch_with_worktree` returning `String`. Pin one worktree and one rebase failure in `tests/error_kinds.rs`: the variant and the exact `CommandError`. Verify with `cargo test error_kinds`.
- [x] 2.2 Do the same for the two carry failures in `conflict_resolution.rs` and the identity failure in `identity.rs`, with a pin for each. Verify with `cargo test error_kinds`.
- [x] 2.3 Do the same for `squash_range/target.rs` and `branches/refs.rs`, with a pin for each. Verify with `cargo test error_kinds`.
- [x] 2.4 Correct the comments on `classify::stale` and `STALE_SUFFIX`, and the sentence in `docs/rules/architecture-rules-rust.md` §4 that lists only `discard_file` and `lifecycle/init` as migrated. Verify that every remaining `Refresh and try again` literal in non-test code under `git/write/` is `STALE_SUFFIX` itself, or is listed with its reason in the §4 text.

## 3. Integration checks

- [x] 3.1 From `src-tauri/`: `cargo fmt --all -- --check`, clippy with `-D warnings` and `cargo test` for both the desktop and the agent feature set pass; `bun run sizes` passes.
