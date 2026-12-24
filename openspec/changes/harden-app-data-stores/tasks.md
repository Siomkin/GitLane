# Tasks

## 1. Shared app-data helpers

- [x] 1.1 Add `src-tauri/src/app_data.rs` and register it in `lib.rs`: move `write_atomically` and `data_dir` from `terminal_agents.rs`, gate only `data_dir` on `desktop` and make it generic over `Runtime`. Create the temp file `0600` on Unix (copy `write_private` from `remote/connections.rs`). Verify with a unit test for the mode and for no leftover temp file after a failed rename.
- [x] 1.2 Add `read_json`, returning the default only for a missing file and otherwise an error with the path and cause. Verify with unit tests for missing, valid, invalid-JSON and unreadable (a directory at the path) input, and that the error does not contain file contents.
- [x] 1.3 Point `terminal_agents/agents.rs`, `terminal_agents/messages.rs`, `acp_agents.rs` and `external_editors/mod.rs` at `app_data`. Replace the bodies of `commands/remote.rs::app_data` and `commands/auth.rs::oauth_client_ids_dir` with `app_data::data_dir`, keeping their error types. Verify with `cargo test terminal_agents acp_agents external_editors` run per filter, and that `grep -rn 'app_data_dir()' src-tauri/src` finds only `app_data.rs`.

## 2. SSH connections

- [x] 2.1 In `remote/connections.rs`, use `read_json` in `save` and `delete`, keep `load` tolerant with a logged warning, and replace `write` / `write_private` with `write_atomically`. Confirm no code matches the old "Couldn't save connections" text. Verify that `saved_connections_file_is_written_owner_only` still passes.
- [x] 2.2 Add tests: save and delete over invalid JSON fail, name the file and leave its bytes unchanged; save with no file creates it; `load` over invalid JSON is empty. Verify that the first two fail without 2.1.
- [x] 2.3 Update the `ssh-connections.json` note in `docs/architecture/remote-ssh.md`. Verify that it states the refusal.

## 3. OAuth client IDs

- [x] 3.1 In `git/oauth/client_ids.rs`, use `read_json` in `set`, keep `get` tolerant with a logged warning, and drop `persist_in`'s own temp-and-rename. Verify that `a_missing_or_corrupt_file_reads_as_no_overrides` still passes.
- [x] 3.2 Add a test that `set` over invalid JSON, both saving and clearing, fails and leaves the bytes unchanged. Verify that it fails without 3.1.

## 4. Integration checks

- [x] 4.1 Add `app_data.rs` to the supporting-modules list in `docs/architecture/rust-backend.md`. Verify that the list matches `lib.rs`.
- [x] 4.2 From `src-tauri/`: `cargo fmt --all -- --check`, clippy with `-D warnings` and `cargo test` for both the desktop and the agent feature set all pass; `bun run sizes` passes.
- [x] 4.3 In `bun run tauri dev` with a deliberately broken `ssh-connections.json`: adding a connection shows the error in the form and the file is unchanged. — manual
