# Proposal

## Why

The checks that a worktree is still registered, has a directory and is where the user saw it are copied across the write layer. Six places look a worktree up by path, and three repeat the full "registered, not bare, directory exists" sequence with nearly identical messages. A fix to one copy will not reach the others.

The same modules also build most of the stale errors that are still plain strings. Their `staleLease` kind is recovered from the text "Refresh and try again." at the IPC edge, so rewording one can silently change what the frontend sees. This continues the archived `rust-write-errors-*` changes. Both problems sit on the same lines, so they are fixed together.

There is no GitHub issue. This change touches **Rust only**. Specs are skipped: it is a refactor, and error kinds, order of checks and command results stay the same.

## What Changes

- **Shared lookups in `git/write/worktrees/`**, returning `WriteError`:
  - `registered_worktree(repo, path)` finds the worktree or fails as stale.
  - `usable_worktree(repo, path)` also refuses a bare or missing one.
  - `detached_worktree_at(repo, path, oid)` also refuses one with a branch checked out or a different HEAD.
- **Callers:** `worktrees/ops.rs`, `worktrees/lifecycle.rs`, `history/rebase.rs` and `worktree_removal_lease.rs` use them.
- **Typed stale errors:** the remaining hand-written "Refresh and try again." strings under `git/write/` become `WriteError::stale`: `worktrees/lifecycle.rs`, `worktrees/ops.rs`, `history/rebase.rs`, `conflict_resolution.rs`, `identity.rs`, `squash_range/target.rs` and `branches/refs.rs`.
- **Comment fix:** the note on `classify::stale` says every producer is already typed, which is not true today.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

_None._ `skip_specs` is set: pure refactor.

## Decisions

- **Order of checks is preserved per caller.** `rebase` checks for an active operation *before* the branch; `validate_detached_worktree` checks it *after* HEAD. The helpers stop at the point where all callers agree, and each caller keeps the rest in its own order.
- **Wording is kept, with one exception.** `create_branch_in_worktree` says "A bare repository has no working tree to attach a branch to."; it takes the shared "A bare repository has no working tree." The menu does not offer the action there, and no test pins the text.
- **`ensure_worktree_registered` keeps its own messages.** It speaks about "the destination", so it keeps its own lookup and only its errors become typed.
- **`delete_branch_with_worktree` keeps returning `String`.** It wraps other errors in longer messages. Its kind is still recovered from the text, so its results are unchanged.
- Copy the pattern from `git/write/head.rs`.

## Risks

- These checks protect history-changing commands. Every command must still refuse in the same situations and before the same mutation. Existing tests cover this; one kind-and-message pin is added per newly typed family.
- No secrets, auth or IPC signature change. The affected commands already accept any error that converts into `CommandError`.
- `worktrees/lifecycle.rs` and `worktree_removal_lease.rs` are in the 251–400 line band. Both should shrink.

## Non-goals

- Removing the text fallback in `classify_failure`, or the `String` conversions on `WriteError`.
- Typing errors in `git/write/` that are not stale errors.
- Moving files (see `rust-write-module-folders`).

## Impact

The Rust files named above and `git/write/tests/error_kinds.rs`.
