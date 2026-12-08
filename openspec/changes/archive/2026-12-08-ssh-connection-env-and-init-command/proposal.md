# Proposal

## Why

Remote SSH repositories launch `gitlane-agent` through a non-interactive `ssh -T` command, so interactive shell setup (such as proxy environment variables or a server helper like `setproxy`) is never applied. Users on servers that require a proxy or custom environment variables for `git`, `gh`, or `glab` cannot fetch, pull, push, or load pull requests from GitLane today (GitHub issue #686).

There is no Jira key for this change (tracked in GitHub issue #686).

## What Changes

- **Saved SSH connection schema & persistence (Rust + IPC + frontend):** Extend `SshConnection` with backwards-compatible optional `env` (an ordered list of `{ key, value }` environment variables) and optional `initCommand` (a pre-agent POSIX `sh` command), validated strictly on both Rust and TypeScript and stored in `ssh-connections.json` with `0o600` file permissions on Unix.
- **Agent launch bootstrap (Rust):** When a saved connection defines `env` and/or `initCommand`, launch `gitlane-agent` via a base64-encoded POSIX `sh` wrapper (safe under fish/tcsh login shells) that isolates stdout/stdin from the JSON-RPC stream, runs `initCommand` first and then exports `env` entries (so explicit overrides win over defaults from a shared script), fails closed on non-zero `initCommand` exit with a dedicated `sshInitCommandFailed` error code, and `exec`s the agent. Connections without `env` or `initCommand` keep the existing fast path unchanged.
- **Connection testing (IPC):** Extend `test_ssh_connection` across all four IPC layers to accept unsaved `env` and `initCommand` overrides alongside `identityFile`, so the connection form tests the exact launch environment and reports init command failures before saving, without persisting or disturbing any live session.
- **Connection UI, live-session reconnect & trust visibility (frontend):** Extend the shared SSH connection form (`OpenRemoteDialog` and `Settings → SSH Connections`) with an env-var key/value editor, an optional POSIX `sh` init command field, vertical scrolling for the add-connection dialog step, an explicit amber non-secret warning callout, concise env/init summary indicators on saved connection rows, and an inline "Changes take effect on next connect" notice with a **Reconnect now** action when editing/saving a connection that currently has an active session. Update `en` and `zh-CN` localization catalogs in lockstep.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `remote/ssh-repos`: extends `SSH connections can be saved and named` and `A connection can be tested before it is saved`, and adds requirements for per-connection agent environment variables and pre-agent init command execution (order, isolation, fail-closed reporting, agent-only scope, live-session reconnect notice, and non-secret visibility). Delta path: `openspec/specs/remote/ssh-repos/spec.md`.

## Non-goals

- **No integrated remote terminal changes:** `pty_spawn_remote` / `terminal_args` continues opening a clean login shell with only the saved connection's host, user, port, and key file; per-connection `env` and `initCommand` apply to `gitlane-agent` only.
- **No agent install/probe changes:** `remote/install.rs` (`probe` and `upload`) stays unchanged; agent binaries are downloaded and verified on the desktop and piped over SSH stdin, so the server needs no proxy or init command during install.
- **No ad-hoc or `~/.ssh/config`-only host config:** `env` and `initCommand` apply only to saved SSH connections in `ssh-connections.json`, not unsaved `~/.ssh/config` hosts or ad-hoc `ssh://` locators.
- **No bash/zsh login-shell sourcing or `PATH` override changes:** `initCommand` runs in POSIX `sh` (users use `. /path/to/script` or `eval "$(setproxy)"` rather than bash-only `source`); `gitlane-agent` continues resolving `PATH` via `crate::shell::path()` for `git`/`gh`/`glab` (modifying `PATH` via connection env/init is a documented limitation, not changed here).
- **No automatic disconnect on save:** Saving edits to a connection never silently drops live remote tabs; the user explicitly triggers reconnect via the inline **Reconnect now** action or on the next connect.
- **No secret storage or new secret-bearing IPC paths:** No credential vaulting, keychain entries, or secret-bearing parameters are added.

## Impact

- **Processes touched:** Rust (`src-tauri/src/git/types/remote.rs`, `src-tauri/src/remote/connections.rs`, `src-tauri/src/remote/bootstrap.rs`, `src-tauri/src/remote/connect.rs`, `src-tauri/src/remote/registry.rs`, `src-tauri/src/remote/ssh_errors.rs`, `src-tauri/src/commands/remote.rs`, `src-tauri/src/commands/remote/connect.rs`), IPC (4-layer lockstep for `SshConnection` and `test_ssh_connection`), and frontend (`src/lib/api/remote.ts`, `src/store/remoteSessions.ts`, `src/hooks/useRemoteSessionEvents.ts`, `src/components/chrome/overlays/dialogs/open-remote/*`, `src/components/chrome/settings/SshConnectionsPanel.tsx`, `src/lib/i18n/locales/{en,zh-CN}/{graph,settings}.json`).
- **Secrets, auth & IPC risk:** Only `approve_https_credential`, `save_provider_token`, and `answer_ssh_prompt` may carry user-entered secrets (`src-tauri/src/commands/registration_tests/secret_paths.rs`). Neither `save_ssh_connection` nor `test_ssh_connection` accepts a secret parameter; `ssh-connections.json` is plaintext (hardened to `0o600` on Unix on atomic write) and SSH command arguments are visible in local and remote process listings. The UI displays an explicit amber warning advising users not to put passwords, proxy URL credentials (`user:pass@`), or API tokens in env vars or init commands, and `git_command` continues stripping `PROVIDER_TOKEN_ENV_VARS` on the server while `redact.rs` redacts embedded URL credentials from any error output.
- **Existing patterns to copy:**
  - Base64-encoded payload inside `sh -c '...'` from `terminal_args` in `src-tauri/src/remote/connect.rs` (safe under fish/tcsh login shells).
  - Stderr execution sentinel from `SCRIPT_RAN` / `SCRIPT_ERROR` in `src-tauri/src/remote/install.rs` to separate post-SSH bootstrap failures from SSH auth/transport errors.
  - Validation and atomic `.tmp` + rename persistence in `src-tauri/src/remote/connections.rs`.
  - Amber warning callout styling (`border-amber-500/25 bg-amber-500/[0.08]` + `WarningIcon`) from `DeleteBranchDialog.tsx` and `DeleteWorktreeDialog.tsx`.
