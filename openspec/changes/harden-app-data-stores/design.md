# Design

## Context

See proposal.md for the motivation. Constraints that shape the approach:

- `git/oauth/client_ids.rs` compiles in the `agent` build and must not name Tauri. `terminal_agents.rs` is `desktop` only.
- `remote/connections.rs` writes `0600`; the other stores use the process default.
- `load` has read-only callers (`for_origin`, `launch_config`, `key_args`, the list command) and two read-modify-write callers (`save`, `delete`).

No engine choice, IPC layer, Zustand store or dependency is involved.

## Goals / Non-Goals

**Goals:** one place for app-data paths and atomic writes; a write path that cannot mistake "unreadable" for "empty".

**Non-Goals:** one generic settings-store abstraction. The stores differ in seeding, migration and validation, so only the file handling is shared.

## Decisions

**A strict read next to the tolerant one.** `app_data::read_json<T: Default>(path) -> Result<T, String>` returns the default only for `NotFound`. `save`, `delete` and `client_ids::set` use it with `?`. The tolerant `load` / `load_in` call it, log the error and fall back to empty. *Alternative:* make every read strict. Rejected: a damaged connections file would then block connecting to hosts that have no saved entry, and a damaged client-ID file would block sign-in to hosts with a built-in ID.

**`app_data.rs` at the crate root.** `write_atomically` and `read_json` are ungated; `data_dir` is `#[cfg(feature = "desktop")]` and generic over `Runtime`, because `commands/remote.rs` is. *Alternative:* leave the helpers in `terminal_agents.rs`. Rejected: `git/oauth` cannot reach a desktop-only module, which is why it has its own copy.

**Always write `0600`.** One function with no mode parameter. These files live in the user's own app-data directory and nothing else reads them. *Alternative:* a `private` flag. Rejected: an option with no caller that needs the looser mode.

**Unique temp names everywhere.** `write_atomically` already names its temp file by process and sequence. The two copies use a fixed `.tmp`, so overlapping writes could collide.

## Risks / Trade-offs

- [A user with a damaged file must fix or delete it by hand] → The error gives the full path. Losing the data silently is worse.
- [Save-failure wording for connections changes slightly to the shared form] → No test or frontend code matches on it; task 2.1 re-checks.
- [Existing settings files become `0600` on their next save] → The owner keeps full access.
