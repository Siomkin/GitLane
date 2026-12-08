# Design

## Context

See [proposal.md](proposal.md) for motivation and scope, and [specs/remote/ssh-repos/spec.md](specs/remote/ssh-repos/spec.md) for normative behavioral requirements.

Today, saved SSH connections live in `<app_data_dir>/ssh-connections.json` (`src-tauri/src/remote/connections.rs`), typed by `SshConnection` (`src-tauri/src/git/types/remote.rs`, mirrored in `src/lib/api/remote.ts`). Connecting to a remote host spawns `ssh -T ... -- ~/.gitlane-server/<ver>/gitlane-agent` (`src-tauri/src/remote/connect.rs`), which talks newline-delimited JSON-RPC over stdin/stdout (`src-tauri/src/remote/session.rs`), with a 45-second `HELLO_TIMEOUT` watchdog and an 8 KiB stderr tail drain (`collect_tail`).

**Engine choice:** This change operates strictly in the desktop SSH transport and session-management layer (`src-tauri/src/remote/` + `src-tauri/src/commands/remote.rs`, desktop-only feature). It does not add libgit2 reads, git CLI writes, or `forge::context()` providers; remote `git`, `gh`, and `glab` processes simply inherit `gitlane-agent`'s process environment once launched. No graph layout work is touched, and no new Rust crates, JS packages, or Tauri plugins are added (`base64`, `serde`, `zod`, and `i18next` are already present; `docs/tauri-plugin-decisions.md` is unaffected).

## Goals / Non-Goals

**Goals:**
- Persist validated per-connection `env` variables and `initCommand` in `ssh-connections.json` with backwards-compatible deserialization and owner-only (`0o600`) Unix permissions.
- Execute `initCommand` and export `env` vars inside a POSIX `sh` bootstrap before `exec`ing `gitlane-agent`, isolated from JSON-RPC stdin/stdout, immune to fish/tcsh login-shell quoting quirks, fail-closed on non-zero init exit, and accurately classified by `ssh_errors`.
- Let `test_ssh_connection` exercise unsaved form values (`identityFile`, `env`, `initCommand`) without saving or disturbing any live session.
- Surface clear UI controls, non-secret warnings, connection-list indicators, and an explicit **Reconnect now** workflow when editing an active connection—all within GitLane's 400-line file-size ceiling and `STORE_DIRECTION` boundaries.

**Non-Goals:**
- Modifying `pty_spawn_remote` / `terminal_args`, `remote/install.rs` (`probe`/`upload`), or `crate::shell::path()` inside `gitlane-agent`.
- Adding a new Tauri command for reconnecting (existing `remote_disconnect` + `remote_connect` suffice).
- Storing or transmitting user secrets through `SshConnection`.

## Decisions

### 1. Data Model, Validation Bounds & File Permissions

- **Rust types (`src-tauri/src/git/types/remote.rs`):**
  - Add `SshEnvVar { pub key: String, pub value: String }` (`#[serde(rename_all = "camelCase")]`).
  - Extend `SshConnection` with:
    - `#[serde(default, skip_serializing_if = "Vec::is_empty")] pub env: Vec<SshEnvVar>`
    - `#[serde(default, skip_serializing_if = "Option::is_none")] pub init_command: Option<String>`
  - **Why `Vec<SshEnvVar>` over `BTreeMap<String, String>`:** Preserves user row order in the UI editor and keeps duplicate-key validation explicit. `#[serde(default)]` guarantees older `ssh-connections.json` files (which `connections::load` would otherwise silently drop on parse failure) continue loading cleanly.
- **TypeScript & Zod (`src/lib/api/remote.ts`):**
  - Add `SshEnvVar` and `sshEnvVarSchema`.
  - Extend `SshConnection` with `env: SshEnvVar[]` and `initCommand: string | null`, and `sshConnectionSchema` with `env: z.array(sshEnvVarSchema).default([])` and `initCommand: z.string().nullable().default(null)` so `assertEqual<z.infer<typeof sshConnectionSchema>, SshConnection>(true)` holds whether Rust omits empty fields (`skip_serializing_if`) or sends them explicitly.
- **Validation (shared rules enforced in Rust `remote/connections.rs` and mirrored in TS `open-remote/model.ts`):**
  - Env key: reject leading/trailing whitespace by matching strict POSIX identifier `^[A-Za-z_][A-Za-z0-9_]*$` (case-sensitive so `http_proxy` and `HTTP_PROXY` coexist; max 128 bytes). Reject duplicate keys (exact case-sensitive match).
  - Env value: reject `\0`, `\n`, `\r` (newlines break single-line UX and invite accidental shell injection confusion); max 4,096 bytes per value.
  - Env count: max 64 entries.
  - `init_command`: trim whitespace-only to `None`; reject `\0`; max 4,096 bytes.
  - Combined remote command cap: enforce a 24 KiB cap on the generated SSH remote command string (checked during validation/build) so the single-argument command stays safely under both Windows `CreateProcessW` (32,767 UTF-16 chars) and Linux `MAX_ARG_STRLEN` (128 KiB).
- **Atomic `0o600` write (`src-tauri/src/remote/connections.rs`):**
  - On `#[cfg(unix)]`, open `ssh-connections.json.tmp` with `OpenOptionsExt::mode(0o600)` (create + write + truncate), explicitly `set_permissions(0o600)` in case a stale `.tmp` existed, write JSON, then atomically `rename` onto `ssh-connections.json`.

### 2. Remote Agent Bootstrap Script, Isolation & Failure Classification

Extract bootstrap generation and sentinel parsing into a focused module `src-tauri/src/remote/bootstrap.rs` (keeping `connect.rs` under the 400-line ceiling).

- **Fast path unchanged:** When `env.is_empty() && init_command.is_none()`, `connect.rs` still passes `format!("~/{}", agent_path())` directly.
- **Login-shell safety (base64 inside `sh -c '...'`):**
  - Mirror `terminal_args` (`connect.rs:74-86`): encode the entire inner POSIX `sh` script as standard base64 (`[A-Za-z0-9+/=]`) and pass:
    ```sh
    sh -c 's=$(printf %s <BASE64> | base64 -d) && eval "$s"'
    ```
  - **Why this over `remote_sh` escaping:** `fish` and `tcsh` interpret `\` (and `tcsh` interprets `!`) inside single quotes. The wrapper above contains zero `'`, `\`, `!`, or user characters; `s=$(...)` decodes without touching fd 0 (`ssh` stdin), unlike piping `base64 -d | sh` which would replace stdin with the script pipe and break JSON-RPC.
- **Inner POSIX `sh` script structure:**
  ```sh
  __gl_agent="$HOME/.gitlane-server/<VERSION>/gitlane-agent"
  __gl_phase=init
  trap '__gl_rc=$?; if [ "$__gl_phase" != "exec" ]; then printf "__GITLANE_INIT_FAILED__:%s\n" "$__gl_rc" >&2; fi' EXIT
  printf '%s\n' '__GITLANE_BOOTSTRAP_STARTED__' >&2
  exec 3>&1 4<&0
  exec 1>&2 </dev/null
  set -e
  eval '<posix-single-quoted init_command>'   # omitted when init_command is None
  __gl_rc=$?
  if [ "$__gl_rc" -ne 0 ]; then exit "$__gl_rc"; fi
  __gl_phase=env
  export KEY1='<posix-single-quoted val1>'    # repeated for each SshEnvVar
  __gl_phase=exec
  trap - EXIT
  set +e
  exec 1>&3 3>&- 0<&4 4<&-
  printf '%s\n' '__GITLANE_BOOTSTRAP_EXEC__' >&2
  exec "$__gl_agent"
  ```
  - **Why `eval '<single-quoted init_command>'` instead of raw inline splicing:** If `init_command` contains a shell syntax error, outer `eval "$s"` still parses cleanly, installs the `EXIT` trap, emits `__GITLANE_BOOTSTRAP_STARTED__`, redirects fds, and then inner `eval` fails and triggers `__GITLANE_INIT_FAILED__:2`.
  - **Why current shell (not subshell):** `init_command` (e.g. `. /etc/setproxy` or `eval "$(setproxy)"`) must mutate the environment inherited by `exec "$__gl_agent"`.
  - **Precedence:** `init_command` runs first, then explicit `export KEY='val'` statements run so per-connection overrides (e.g. `no_proxy`) reliably win over defaults set by a shared server script.
  - **JSON-RPC isolation:** Saving stdout to fd 3 and stdin to fd 4, redirecting `1>&2 </dev/null` during init/env, and restoring `1>&3 3>&- 0<&4 4<&-` before `exec` guarantees chatty init scripts cannot corrupt JSON-RPC framing and stdin-reading init scripts cannot hang or steal the client's first RPC frame. Diagnostics flow into `collect_tail(stderr)`.
  - **Fail-closed + error classification (`src-tauri/src/remote/ssh_errors.rs`):**
    - Add `pub const SSH_INIT_COMMAND_FAILED: &str = "sshInitCommandFailed";`.
    - In `connect.rs`, on `HelloError::Closed` (when bootstrap was used), inspect stderr sentinels before falling back to `ssh_errors::classify`:
      1. `__GITLANE_INIT_FAILED__:<rc>` present → `SSH_INIT_COMMAND_FAILED` naming `host`, exit code, and last non-sentinel stderr line (redacted via `crate::redact::redact_secrets`).
      2. `__GITLANE_BOOTSTRAP_STARTED__` present and `__GITLANE_BOOTSTRAP_EXEC__` absent → `SSH_INIT_COMMAND_FAILED` (handles e.g. an init command that cleared the trap before exiting).
      3. `__GITLANE_BOOTSTRAP_EXEC__` present → `AGENT_INSTALL` (SSH and init both succeeded; agent binary failed to exec, never misclassified as `SSH_AUTH_REQUIRED`).
      4. No sentinel → existing `ssh_errors::classify(host, &stderr)` (real SSH error).
    - Hanging init commands remain bounded by the existing 45-second `HELLO_TIMEOUT` watchdog (`connect.rs:185-210`).
  - **Alternative considered:** Running `bash -lc` so `source` and `~/.bashrc` work automatically. Rejected because target servers may not have `bash`, interactive `.bashrc` files can print banners/prompt/fail unexpectedly, and POSIX `sh` matches `install.rs` and `terminal_args`. Helper copy in the UI explicitly notes POSIX `sh` syntax (`. /path/to/script` or `eval "$(setproxy)"`).

### 3. Four-Layer IPC Lockstep & `test_ssh_connection` Overrides

All remote commands remain `LOCAL_ONLY` (`src-tauri/src/commands/registration_tests/remote_split.rs`), `async fn` + `blocking()` (`thread_placement.rs`), and free of secret-word parameter names (`secret_paths.rs`).

| Layer | Files | Changes |
| --- | --- | --- |
| 1. Rust impl | `src-tauri/src/remote/connections.rs`, `src-tauri/src/remote/bootstrap.rs` (new, registered in `src-tauri/src/remote.rs`), `src-tauri/src/remote/connect.rs`, `src-tauri/src/remote/registry.rs`, `src-tauri/src/remote/ssh_errors.rs` | Validate `env` & `init_command`, `0o600` atomic write, `LaunchConfig` helper, POSIX `sh` bootstrap builder & sentinel classification, and preserve `host.repos` in `RemoteSessions::disconnect` (closing only `host.session`) so explicit reconnect keeps open tabs tracked and re-installs `watch_repo` for every open tab on `origin`. |
| 2. Command + handler | `src-tauri/src/commands/remote.rs` + private submodule `src-tauri/src/commands/remote/connect.rs` (`lib.rs` handler list unchanged—no new commands) | Extract `connect_to` + `ANNOUNCED` into `commands/remote/connect.rs` (keeping `src-tauri/src/remote/` completely Tauri-free and `commands/registration_tests.rs` clean). Extend `test_ssh_connection(app, locator, identity_file, env: Vec<SshEnvVar>, init_command: Option<String>)` to validate and pass explicit `LaunchOverrides` into `connect_to` (not falling back to saved `env`/`init_command`, so clearing them in the form is accurately tested). When no overrides are supplied (called via `session_for`), `connect_to` loads `LaunchConfig` from `connections::for_origin(&data, &origin)`. |
| 3. Serde types | `src-tauri/src/git/types/remote.rs` | Add `SshEnvVar`; extend `SshConnection` with `env` and `init_command`. |
| 4. Typed TS API | `src/lib/api/remote.ts` (re-exported via `src/lib/api/index.ts`) | Add `SshEnvVar` + `sshEnvVarSchema`; extend `SshConnection` + `sshConnectionSchema`; extend `testSshConnection(locator, identityFile, env, initCommand)` sending `{ locator, identityFile, env, initCommand }` in lockstep with `argument_names.rs`. |

### 4. Frontend Store, Reconnect Flow & Component Split

- **Zustand store (`src/store/remoteSessions.ts` — leaf store):**
  - Remains a leaf store (never imports `useRepo`, preserving `STORE_DIRECTION`).
  - Extend `testConnection(locator, identityFile, env, initCommand)` to forward to `api.testSshConnection`.
  - Add `disconnect(origin)` (wraps `api.remoteDisconnect(`${origin}/`)`), `reconnectingOrigins: Record<string, boolean>`, and `reconnect(origin)`:
    - Marks `origin` in `reconnectingOrigins`, calls `api.remoteDisconnect(`${origin}/`)`, then calls `api.remoteConnect(`${origin}/`)`, and clears `reconnectingOrigins[origin]` in `finally`.
    - `useRemoteSessionEvents.ts` checks `!useRemoteSessions.getState().reconnectingOrigins[event.origin]` before triggering its automatic `disconnected → refresh()` bounce, preventing a double-connect race when the user clicks **Reconnect now** (especially if the new `initCommand` fails).
- **Live-session reconnect UX (`SshConnectionsPanel.tsx` & `ConnectionForm.tsx`):**
  - Saving a connection never auto-disconnects live sessions.
  - While editing a connection whose origin has `byOrigin[origin]?.state === "connected"`, `ConnectionForm` shows an inline note that saved changes apply on next connect.
  - On `onSaved` in `SshConnectionsPanel`, if the saved connection's origin (or the edited connection's previous origin if still connected) has `byOrigin[origin]?.state === "connected"`, display an inline notice banner above the list (`"Changes to <name> take effect on next connect."`) with a **Reconnect now** button and dismiss button.
  - Clicking **Reconnect now** invokes `useRemoteSessions.getState().reconnect(origin)`. Because `RemoteSessions::disconnect` preserves `host.repos`, the subsequent `remote_connect` re-installs `watch_repo` on the new agent for every open tab on `origin` (active and background) without breaking tab ref-counting. On success, `SshConnectionsPanel` checks `useRepo.getState()` (allowed in components, keeping `remoteSessions` a leaf store): if the active tab (`summary?.path` or `missingRepo?.path`) is on `origin`, it calls `loadRepo(activePath)` so the active tab re-reads repository state. On failure, the error renders inline inside the banner so the user can edit and retry.
- **Folder-module split & scrolling (`open-remote/`):**
  - Split env-var rows and init-command UI into `src/components/chrome/overlays/dialogs/open-remote/EnvVarsEditor.tsx` (key/value rows with add/remove controls, placeholders like `https_proxy` / `http://127.0.0.1:7890`, POSIX `sh` init command textarea/input, and the amber non-secret warning callout using `border-amber-500/25 bg-amber-500/[0.08]` + `WarningIcon`).
  - Keep pure validation helpers (`envProblem`, `initCommandProblem`, `connectionBadges` summary helper) in `open-remote/model.ts`.
  - Surface validation errors in `ConnectionForm.tsx` whenever env/init/host/port/key fields have a problem (not gated solely on `form.name` being non-empty).
  - Add `max-h-[85vh] overflow-y-auto` to `OpenRemoteDialog`'s `ModalFrame` `panelClassName` so the `add` step scrolls cleanly on shorter viewports.
  - Display concise summary indicators (e.g. `2 env vars · init command`) on saved connection rows in both `SshConnectionsPanel.tsx` and `HostPicker.tsx`.
  - Update `src/lib/i18n/locales/{en,zh-CN}/{graph,settings}.json` in lockstep (verified by `catalogParity.test.ts`).

### 5. Size-Ceiling Plan

| File | Current lines | Ceiling | Plan |
| --- | --- | --- | --- |
| `src-tauri/src/commands/remote.rs` | 388 | 400 | Tight margin (12 lines). Extract `connect_to` + `ANNOUNCED` into a private submodule `src-tauri/src/commands/remote/connect.rs` (keeping `src-tauri/src/remote/` Tauri-free) so `commands/remote.rs` drops well below 300 lines. |
| `src-tauri/src/remote/connect.rs` | 345 | 400 | Extract bootstrap builder + sentinel parser into `src-tauri/src/remote/bootstrap.rs` so `connect.rs` stays ~355 lines. |
| `src-tauri/src/remote/connections.rs` | 169 | 400 | Add env/init validation + `0o600` write (~250 lines); keep tests in existing `connections/tests.rs`. |
| `src/components/chrome/overlays/dialogs/open-remote/ConnectionForm.tsx` | 163 | 400 | Extract `EnvVarsEditor.tsx`; `ConnectionForm.tsx` stays ~210 lines, `EnvVarsEditor.tsx` ~150 lines. |
| `src/components/chrome/settings/SshConnectionsPanel.tsx` | 109 | 400 | Add inline reconnect notice + row indicators (~180 lines). |
| `src/components/chrome/overlays/dialogs/open-remote/model.ts` | 95 | 400 | Add env/init validation + summary helpers (~180 lines). |

## Risks / Trade-offs

- **[Plaintext config & `ps` argv visibility]** → `ssh-connections.json` is plaintext (hardened to `0o600` on Unix) and `ssh` argv (even base64-encoded) is readable by local/remote `ps`. Mitigated by keeping `SshConnection` strictly non-secret (never adding secret parameters to IPC), displaying an explicit amber warning in the form against passwords, `user:pass@` proxy credentials, and API tokens, relying on `git_command` stripping `PROVIDER_TOKEN_ENV_VARS` on the server, and redacting URL userinfo in `ssh_errors` via `redact::redact_secrets`.
- **[`PATH` overridden by `crate::shell::path()` in `gitlane-agent`]** → Inside `gitlane-agent`, `git_command`, `gh_command`, `glab_command`, and `agent/serve.rs` explicitly set `PATH` from `crate::shell::path()` (which probes `$SHELL -lic`), so a `PATH` change in connection `env`/`initCommand` can be overwritten by the login shell's rc files. Documented explicitly as a known limitation and non-goal; proxy/TLS/git env vars (`http_proxy`, `https_proxy`, `all_proxy`, `no_proxy`, `SSL_CERT_FILE`, `GIT_SSH_COMMAND`, etc.) are inherited without issue.
- **[`source` / bashisms in `initCommand`]** → On Debian/Ubuntu `/bin/sh` is `dash`, which rejects bash-only `source`. Mitigated by documenting POSIX `sh` execution in the UI helper text (`. /path/to/script` or `eval "$(setproxy)"`) and surfacing exact stderr detail when `initCommand` fails.
- **[Command-line length limits on Windows/Linux]** → Base64 encoding expands payload size by ~33%, and single-quote escaping expands quotes. Mitigated by per-field caps (64 vars, 4 KiB value/init) plus a 24 KiB cap on the final generated remote command string.
- **[Missing `base64` on exotic Linux servers]** → `terminal_args` already relies on `base64 -d` on supported Linux x86_64/aarch64 servers; if `base64` is absent, `sh` exits non-zero before `__GITLANE_BOOTSTRAP_STARTED__` and `ssh_errors` surfaces the stderr detail.
