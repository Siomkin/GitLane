# Proposal

## Why

`git/write/` has 37 files at its top level, and two features are spread across it:

- **Stashes** live in `stashes.rs`, `stash_push.rs`, `stash_rename.rs`, `empty_dirs.rs` and `worktrees/stash.rs`. The drop-by-oid helpers sit in the worktree module, so `stashes` imports `worktrees` and `worktrees` imports `stash_push`: a cycle.
- **The worktree removal lease** sits beside `worktrees/`, although its production callers are `worktrees/lifecycle.rs` and the preview command in `commands/worktrees.rs`.

Separately, two references point upward out of `git/`, against the direction in `docs/architecture/rust-backend.md`: the sign-in code imports its progress type from `crate::events`, and `open_path.rs` calls `crate::external_editors`. The existing test only catches Tauri names.

There is no GitHub issue. This change touches **Rust only**. Specs are skipped: files move and behaviour does not change.

## What Changes

- **`stashes/` folder** under the `stashes.rs` facade: `push.rs` (was `stash_push.rs`), `rename.rs` (was `stash_rename.rs`), `empty_dirs.rs`, and `by_oid.rs` with `drop_stash_by_oid` and `stash_ref_of` from `worktrees/stash.rs`. The hand-off helpers stay in `worktrees/stash.rs`, which then depends on `stashes` in one direction only.
- **`worktrees/removal_lease.rs`** (was `worktree_removal_lease.rs`).
- **`SignInProgress`** moves to `git/forge/signin`, next to the code that emits it. `events.rs` keeps the event name and lists the type among the payloads owned by their domain, as it does for clone and OAuth progress.
- **Editor launch** moves up: `git/write/open_path.rs` exposes the checked path lookup, and `commands/files.rs` launches the editor.
- **A guard test** fails when non-test code under `git/` names `crate::commands`, `crate::events`, `crate::external_editors` or another module above it.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

_None._ `skip_specs` is set: pure refactor.

## Decisions

- **Callers name the new owner** (`git::write::stashes::rename::stash_rename`). `write.rs` stays declarations only (GL-356), with no aliases for the old paths.
- **Only these two groups move.** The other top-level files are single-purpose with callers across the layer. Grouping them would be churn without removing a dependency.
- **`state_lease` and `hard_reset_lease` stay put.** Reset, discard, merge undo and file state all use them.
- Follow the pure-move check in `docs/rules/architecture-rules-rust.md` §6.

## Risks

- **Security-relevant move:** the editor launch relies on the path check that refuses symlinks, `.git` and paths outside the repository. The command must launch only the path that the lookup returned. The existing escape tests move with it and must keep failing closed.
- No IPC signature, type or registration change. No secrets or auth change.
- Conflicts with `rust-worktree-guards`, which edits the same files. Apply that one first.

## Non-goals

- Grouping the auth modules under `git/`, or reorganising the crate root.
- Splitting files or functions, or splitting inline test modules.
- Renaming functions.

## Impact

The files above, their callers in `commands/` and tests, `events.rs`, `registration_tests/tauri_free_core.rs`, and `docs/architecture/rust-backend.md`.
