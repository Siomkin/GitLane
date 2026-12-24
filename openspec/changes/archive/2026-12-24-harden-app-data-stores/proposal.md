# Proposal

## Why

Two settings files can be wiped by an ordinary edit. `remote/connections.rs` and `git/oauth/client_ids.rs` treat a file they cannot read or parse as empty, and their save path then writes that empty list back plus the one new entry. A damaged file, or one briefly unreadable, therefore loses every saved SSH connection or OAuth client ID.

Found by reading the code in a backend review; not reported by a user. There is no GitHub issue. This change touches **Rust only**.

## What Changes

- Saving or deleting an SSH connection, and saving or clearing an OAuth client ID, refuses when the existing file cannot be read or parsed. The file is left as it is and the error names it. A missing file still counts as empty.
- Reads stay tolerant: listing, connecting and signing in behave as today. A damaged file is now logged as a warning.
- `data_dir` and `write_atomically` move out of `terminal_agents.rs`, which three unrelated modules already borrow them from, into a new top-level `app_data.rs`. The two stores above drop their own copies of the atomic write and use it.
- Every file written through the shared helper is owner-only (`0600`) on Unix, as `ssh-connections.json` already is.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `ipc/commands`: saved SSH connections are never replaced when the existing file cannot be read.
- `accounts/transport`: the same guarantee for per-host OAuth client IDs.

## Non-goals

- Agent, editor and AI-message settings. Their save receives the full list from Settings, so it cannot lose entries the same way. Their fallback to defaults on a damaged file is unchanged.
- Repairing a damaged file, keeping backups, or a new Settings banner.
- Refusing to connect when the saved-connection file is damaged.
- A lock around overlapping saves.

## Impact

- **Rust:** new `app_data.rs`; `terminal_agents.rs` and its `agents.rs` / `messages.rs`, `acp_agents.rs`, `external_editors/mod.rs`, `remote/connections.rs`, `git/oauth/client_ids.rs`, `commands/remote.rs`, `commands/auth.rs`, and `lib.rs` (module registration, plus two single-use imports inlined to stay within 400 lines).
- **IPC:** no signature, type or registration change. `save_ssh_connection`, `delete_ssh_connection` and the OAuth client-ID command can now fail for one more reason. The connection form already shows save errors.
- **Secrets:** none involved. An OAuth client ID is public, and a key file is stored by path only. The error carries a file path and a parse position, never file contents.
