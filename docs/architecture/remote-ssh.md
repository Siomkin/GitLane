# Remote Repositories over SSH

A repository on another machine is opened as `ssh://[user@]host[:port]/abs/path`. The
locator is the repository's key everywhere a local path is. The code stays on the
server: GitLane runs its own git core there as `gitlane-agent`, and only command
results cross the connection.

## The agent (`src-tauri/src/agent/`)

Built from this crate with `--no-default-features --features agent`, which leaves out
Tauri, the keychain, and the PTY. Its entry point is `src/bin/gitlane-agent.rs`:

- `dispatch.rs` — the remote-capable command table.
- `run.rs` and `serve.rs` — request execution loop.
- `protocol.rs` — JSON-lines frames, compressed above 64 KiB.

It runs the same `commands::*` functions as the desktop and watches the repository
through `watcher.rs` with an `OnChange` callback in place of an `AppHandle`.

## The desktop side (`src-tauri/src/remote/`)

- `locator.rs` — parses locators and refuses option-like hosts.
- `connect.rs` — runs the user's own `ssh -T`, with no host-key override and no agent forwarding.
- `bootstrap.rs` — builds the remote agent command for a saved connection's `LaunchConfig`.
  Empty configs use the direct `install::launch_script()` fast path; connections with `env`
  or `initCommand` run a base64-encoded POSIX `sh` wrapper (with `-d`/`-D` fallback, safe
  under fish/tcsh login shells) that isolates stdout/stdin from JSON-RPC, runs `initCommand`
  before explicit `env` overrides, fails closed with `sshInitCommandFailed` via stderr
  sentinels (`ssh_errors.rs`), and then runs `install::launch_body()` (verifying non-symlink,
  ownership, and macOS ACL invariants) before `exec`ing `gitlane-agent`. Applies to agent
  startup only, never to `install.rs` or `terminal_args`. Note that inside `gitlane-agent`, `crate::shell::path()` still resolves
  `PATH` via `$SHELL -lic` for `git`/`gh`/`glab`, so `PATH` changes in connection
  `env`/`initCommand` can be overwritten while proxy, TLS, and git variables (`https_proxy`,
  `no_proxy`, `SSL_CERT_FILE`, etc.) are inherited normally.
- `askpass.rs` — brings `ssh`'s questions (password, passphrase, trusting a new host key)
  into the app: `ssh` re-runs this binary as `SSH_ASKPASS`, which asks the app over a
  nonce-guarded loopback for one connect attempt (`ssh-prompt` event, answered by `answer_ssh_prompt`).
- `session.rs` — keeps one session per host.
- `registry.rs` — shares sessions, ends them when the last tab closes, and preserves open
  repository tracking across explicit `disconnect` so reconnecting re-installs every tab's watch.
- `forward.rs` — rewrites arguments and events.
- `connections.rs` — keeps saved SSH connections (name, host, user, port, key file path,
  optional non-secret `env` variables and POSIX `sh` `initCommand`) in
  `ssh-connections.json` in app data (written `0o600` on Unix), one per origin. A file that
  cannot be read lists as empty, but saving and deleting refuse rather than overwrite it. A key file
  rides every `ssh` of that origin's connect as `-i … -o IdentitiesOnly=yes`.
- `install.rs` — agent delivery: probe, download, verification with the updater key, upload
  to `~/.gitlane-server/<version>/`, and pruning. That directory is owner-only, and only an
  agent the user owns is run. The signed `.gz` and its `.sig` are cached in app data and
  re-verified on every install; `GITLANE_AGENT_PATH` (an unsigned local agent) is read in
  debug builds only.

`commands/remote.rs` (with session establishment in `commands/remote/connect.rs`) holds
`remote_invoke`, `remote_connect`, `remote_disconnect`, `test_ssh_connection` (a fresh,
unregistered connection for the form's Test, including unsaved `identityFile`, `env`, and
`initCommand` overrides), the prompt pair `answer_ssh_prompt` / `list_ssh_prompts`, the
saved-connection commands, and `list_ssh_hosts`. A reconnect re-installs the watches of the
host's open repositories; `unwatch_repo` never connects.

## Routing and classification

- **Routing:** The frontend's `invoke()` sends any call whose `path`/`worktreePath` is a
  locator to `remote_invoke`. A local-only command that reaches the host itself takes
  `locator` instead, so it stays on this computer (e.g. `remote_connect`,
  `pty_spawn_remote`: a remote tab's terminal is the user's own `ssh -t` in a local PTY,
  with no agent involved).
- **Classification:** Every command is either remote-capable (in the agent table) or in
  `LOCAL_ONLY` (`registration_tests/remote_split.rs`). Local-only features are off for
  remote tabs via `useIsRemoteRepo`. A lost host is the missing-repo state's `"disconnected"` kind.

## Credentials and pull requests

- **Credentials:** Fetch, pull, and push run with the server's own credentials, and no
  GitLane secret or account ref is sent. For GitHub HTTPS remotes the agent uses the
  server's own `gh` login (`transport_auth::use_server_gh`). An auth failure names the
  server and what to run there (`remote/server_auth.rs`, `lib/gitError.ts`). Rules:
  [architecture-rules.md §1](../rules/architecture-rules.md); design:
  `openspec/changes/archive/2026-10-30-remote-ssh-repos/`.
- **Pull requests & forge links:** The PR commands (`commands/pulls.rs`) are remote-capable
  and run as the server's own `gh`/`glab` login. `without_accounts` strips their `account`, and
  `forge_server_login` reports that login (`useServerLogin`) for the SSH chip, the PR
  panel's sign-in hint, and the "Runs on `<host>` as `<login>`" label on writes. Per-remote
  `.git/config` overrides (`remote.<name>.gitlaneForge` / `remote.<name>.gitlaneWebUrl`, written
  via remote-capable `set_remote_forge_config`) work identically on SSH tabs so custom-domain /
  custom-port web links stay accurate. Bitbucket, Cursor Origin, Gitea, and Forgejo rely on
  credentials/tokens on this computer (never forwarded to the remote host), so the agent refuses
  their PR calls with `unsupportedOnRemote`.
