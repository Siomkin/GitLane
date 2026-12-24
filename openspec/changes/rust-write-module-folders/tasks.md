# Tasks

## 1. Stashes folder

- [x] 1.1 Move `drop_stash_by_oid` and `stash_ref_of` from `worktrees/stash.rs` to `stashes/by_oid.rs`, and update `conflict_resolution.rs`, `stash_rename.rs` and `worktrees/`. Verify that `grep -rn 'worktrees' src-tauri/src/git/write/stashes*` finds no import.
- [x] 1.2 Move `stash_push.rs`, `stash_rename.rs` and `empty_dirs.rs` into `stashes/` as `push.rs`, `rename.rs` and `empty_dirs.rs` with `git mv`. Update `commands/commits.rs`, `worktrees/stash.rs`, `git/read/tests/sha256/operations.rs` and the stash tests. Verify with `cargo clippy --all-targets` and `cargo test stash`.

## 2. Removal lease

- [x] 2.1 Move `worktree_removal_lease.rs` to `worktrees/removal_lease.rs` with `git mv`. Keep the preview reachable from `commands/worktrees.rs` and the validation reachable from the tests that name it. Verify with `cargo test worktree_lease error_kinds` run per filter.

## 3. Upward references

- [x] 3.1 Move `SignInProgress` from `events.rs` to `git/forge/signin`, re-export it from `git/forge.rs` for `commands/github.rs`, and update the payload note in `events.rs`. Verify that the event parity tests and `cargo test signin` pass, and that its serialized fields are unchanged.
- [x] 3.2 Replace `open_path_in_editor` in `git/write/open_path.rs` with a function that returns the checked file and worktree paths, and launch the editor from `commands/files.rs` with exactly those paths. Move the escape, symlink and literal-filename tests so that they exercise the lookup and launch together. Verify that every former assertion still exists and passes.
- [x] 3.3 Extend `registration_tests/tauri_free_core.rs` to reject references from non-test code under `git/` to `commands`, `events`, `external_editors`, `remote`, `agent`, `terminal`, `terminal_agents`, `acp`, `auth_providers`, `watcher` and `updater`. Skip comments and `#[cfg(test)]` modules. Verify that it fails when 3.1 is reverted.

## 4. Docs and integration checks

- [x] 4.1 Update `docs/architecture/rust-backend.md` with the folders and the new guard, and any path in `docs/rules/` that names a moved file. Verify that grepping `docs/architecture` and `docs/rules` for the old module names finds nothing.
- [x] 4.2 Check that groups 1 and 2 are pure moves with the line comparison in `architecture-rules-rust.md` §6. Every remaining difference is an import, a `mod` line, visibility or a path.
- [x] 4.3 From `src-tauri/`: `cargo fmt --all -- --check`, clippy with `-D warnings` and `cargo test` for both the desktop and the agent feature set pass; the number of unresolved links from `cargo doc --no-deps --document-private-items` does not grow; `bun run sizes` passes.
