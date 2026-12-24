# Tasks

## 1. Forge helpers

- [x] 1.1 Add one keychain lookup for a provider key and `GithubAccountRef`, returning `Result<Option<String>, GithubError>`, and use it in `gh_provider.rs`, `gitlab/mod.rs`, `bitbucket/mod.rs` and `gitea/mod.rs`. Take the store as a parameter so that it is tested with `MemoryStore`. Verify with tests for a found and a missing token and a keychain error, and that `grep -rn 'KeyringStore::new()' src-tauri/src/git/forge` finds one place.
- [x] 1.2 Move the JSON parse helper to `forge/rest.rs` and delete the copies in `gitlab/ops.rs`, `bitbucket/ops.rs` and `gitea/pagination.rs`. Verify with `cargo test forge`, and that the error classification in `forge/domain/error.rs` still matches the text.

## 2. Working status

- [x] 2.1 In `git/status/working.rs`, extract the staged and unstaged status choices, the shared lookup of a change's path and previous path, and the untracked-file probe. Keep the order of the checks and the comments that explain it. Verify that `cargo test status` passes with no test edited, and that clippy's `too_many_lines` no longer reports `working_changes`.

## 3. Test fixtures

- [x] 3.1 Replace the plain temporary-folder types with `PrivateTempDir` in `diagnostics.rs`, `acp_agents.rs`, `launch_paths.rs`, `cli_launcher/unix.rs`, `external_editors/tests/mod.rs`, `terminal_agents/tests/storage.rs`, `git/directory.rs`, `git/oauth/client_ids.rs`, `git/oauth/tests/support.rs`, `git/credential_bridge/tests/support.rs` and `remote/connections/tests.rs`. Where a test needs a folder that does not exist yet, use a child path. Verify that the number of tests is unchanged and all pass.
- [x] 3.2 Add one `TestRepo` to `test_support.rs` and use it in `git/write/` `open_path.rs`, `identity.rs`, `index_lock.rs`, `reveal.rs`, `cli.rs` and `ignore.rs`. Verify that the number of tests is unchanged and all pass.
- [x] 3.3 Name `test_support` in the testing section of `docs/architecture/rust-backend.md` as the place for shared fixtures. Verify that both types are mentioned.

## 4. Integration checks

- [x] 4.1 From `src-tauri/`: `cargo fmt --all -- --check`, clippy with `-D warnings` and `cargo test` for both the desktop and the agent feature set pass; `bun run sizes` passes.
