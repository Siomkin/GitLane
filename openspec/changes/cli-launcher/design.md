# Design

## Context

`platform/cli-open` (shipped in `v2.10.0`) already provides:
- `src-tauri/src/launch_paths.rs`: `parse_cli_args` (positional paths, relative resolution against `cwd`, regular file → parent dir, `--`, `-h`/`--help`, `-V`/`--version`, macOS LaunchServices flag filtering), `LaunchPathsState` (`take_pending` / `push_or_ready` with `frontend_ready` latch), and `deliver_open_paths` (currently `#[cfg(target_os = "macos")]`).
- `src-tauri/src/lib.rs`: askpass checks first, then `parse_cli_args`, then Tauri builder with `RunEvent::Opened` on macOS.
- `src/app-shell/useAppBootstrap.ts` + `src/store/repoTab/openLaunchPaths.ts`: listens to `OPEN_PATHS_REQUESTED` before `take_launch_paths` drains startup paths, and routes warm opens through `guardDirtyFileView`.

Two pieces remain to deliver the `gitlane .` experience requested in GitHub #771:
1. Forwarding direct CLI invocations (`gitlane .` / `GitLane .`) to an already-running release instance on all desktop OSes (the single-instance half of GL-50).
2. An in-app installable `gitlane` CLI launcher on `PATH` (macOS, Linux, Windows) controlled from Settings → General and the macOS `GitLane` app menu.

**Engine choice:** Desktop app-lifecycle and OS integration plumbing (`#[cfg(feature = "desktop")]`). Does not touch `src-tauri/src/git/` (no libgit2 read, git CLI write, or forge provider changes) and leaves the headless `gitlane-agent` build (`--no-default-features --features agent`) untouched.

## Goals / Non-Goals

**Goals:**
- Forward release-build CLI invocations to the running GitLane window on macOS, Linux, and Windows, focusing the window even when invoked with zero path arguments.
- Keep `bun run tauri dev` (debug builds) completely isolated from an installed release `GitLane.app`.
- Install/update/uninstall a GitLane-owned `gitlane` CLI launcher on `PATH` across macOS, Linux, and Windows with zero privilege escalation and strict ownership-marker safety.
- Surface status, `PATH` guidance, and Install/Update/Uninstall controls in Settings → General (all 6 locales) plus a Fork-style item in the macOS `GitLane` app menu.

**Non-Goals:**
- `tauri-plugin-deep-link` or `gitlane://` URL schemes (remain deferred under GL-50).
- `sudo` / `osascript` / UAC elevation to write into root-owned directories.
- Homebrew Cask / NSIS / `.deb` / `.rpm` packaging-time `PATH` hooks.

## Decisions

### D1. Release-only `tauri-plugin-single-instance` wired into `launch_paths::deliver_open_paths`

- **Dependency audit (`docs/tauri-plugin-decisions.md`):** Add `tauri-plugin-single-instance = "2"` behind `desktop` feature in `src-tauri/Cargo.toml`. No JS package, no `capabilities/default.json` permission, no CSP change. Update `docs/tauri-plugin-decisions.md` to move Single Instance from Deferred to Installed (noting Deep Link remains deferred under GL-50).
- **Registration order in `src-tauri/src/lib.rs`:**
  1. `git::credential_bridge::is_askpass_invocation()` → exit.
  2. `remote::askpass::is_invocation()` → exit.
  3. `launch_paths::parse_cli_args(std::env::args_os().skip(1), &cwd)` → on `PrintVersion` / `PrintHelp`, attach to the parent console on Windows if stdout is not redirected (see D1a), print to stdout, and exit (so `gitlane --version` and `gitlane --help` never lock or wake the running app).
  4. Register `tauri_plugin_single_instance::init(...)` as the **first** plugin on `tauri::Builder::default()`, gated with `#[cfg(not(debug_assertions))]` so debug builds (`bun run tauri dev`) never collide with an installed release app.
- **Callback behavior:**
  - Receives `|app, args, cwd|`.
  - Runs `launch_paths::parse_cli_args(args.into_iter().skip(1), Path::new(&cwd))`.
  - On `CliAction::Launch(paths)`: calls `launch_paths::deliver_open_paths(app, paths)` (generalized from `#[cfg(target_os = "macos")]` to all desktop targets).
  - Update `deliver_open_paths` so that when `paths.is_empty()` and `frontend_ready` is true, it still unminimizes/shows/focuses `"main"` (so running `gitlane` with no arguments brings the existing window to the front) without emitting an empty `OPEN_PATHS_REQUESTED` event.

### D1a. Windows release-build console attachment for `--help` / `--version`

`src-tauri/src/main.rs` sets `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]`, so a Windows release build has no console attached by default when invoked from `cmd.exe` or PowerShell. Without explicit attachment, `println!` for `--help` / `--version` is silently discarded.

- Add a `#[cfg(target_os = "windows")]` helper (`launch_paths::prepare_cli_stdout()`) called only on `CliAction::PrintVersion` and `CliAction::PrintHelp`:
  - Inspect `GetStdHandle(STD_OUTPUT_HANDLE)` and `GetFileType(handle)`.
  - If stdout is already redirected to a pipe or file (`FILE_TYPE_PIPE` / `FILE_TYPE_DISK`), do **not** call `AttachConsole` so `gitlane --version > out.txt` and PowerShell command substitution `$(gitlane --version)` preserve redirected stdout cleanly.
  - Otherwise, call `AttachConsole(ATTACH_PARENT_PROCESS)` so `println!` writes directly to the caller's terminal.
- Add `Win32_System_Console` and `Win32_Storage_FileSystem` to the existing Windows-only `windows-sys` feature list in `src-tauri/Cargo.toml` (no new crate).

*Alternatives considered:*
- Enabling single-instance in debug builds with a separate `identifier`: Rejected because changing the bundle identifier in dev alters app-data, window-state, and macOS keychain service lookups. Gating with `#[cfg(not(debug_assertions))]` keeps dev isolated with zero side effects.

### D2. Cross-platform `src-tauri/src/cli_launcher/` module architecture

Split into cohesive files under `src-tauri/src/cli_launcher/` (all `#[cfg(feature = "desktop")]`, each well under the 400-line ceiling):
- `mod.rs`: public types (`CliLauncherState`, `CliLauncherStatus`, `CliLauncherActionResult`), top-level `status()`, `install()`, `uninstall()`, and OS dispatch.
- `shim.rs`: pure shim generation, ownership-marker detection, and target-extraction helpers for POSIX (`# gitlane-cli-launcher`) and Windows (`REM gitlane-cli-launcher`).
- `unix.rs` (`#[cfg(unix)]`): macOS & Linux install-dir resolution, `PATH` check (reusing `crate::shell::path()` so macOS GUI apps see the user's real login-shell `PATH`), atomic write + `0o755` permissions, and safe uninstall.
- `windows.rs` (`#[cfg(target_os = "windows")]`): `%LOCALAPPDATA%\GitLane\bin\gitlane.cmd` write/remove and `HKCU\Environment\Path` read/add/remove + `WM_SETTINGCHANGE` broadcast (using `windows-sys` with `Win32_System_Registry`, `Win32_System_Console`, and `Win32_Storage_FileSystem` added to the existing Windows-only `windows-sys` feature list, avoiding any new Windows crate).

**Target directory & shim behavior by OS:**
- **Debug-build isolation (`#[cfg(debug_assertions)]`):**
  - Debug builds MUST NOT read, overwrite, update, or delete a release `gitlane` launcher or touch the release Windows `PATH` entry.
  - In debug builds, the launcher uses an isolated command name (`gitlane-dev` on Unix, `gitlane-dev.cmd` in `%LOCALAPPDATA%\GitLane\bin-dev\` on Windows), a distinct ownership marker (`# gitlane-cli-launcher-dev` / `REM gitlane-cli-launcher-dev`), and honors an optional `GITLANE_CLI_LAUNCHER_DIR` env override (ignored in release builds) so `bun run tauri dev` verification runs completely isolated from any installed production `gitlane`.
- **macOS (release):**
  - Resolve the target executable from `current_exe()` (e.g., `/Applications/GitLane.app/Contents/MacOS/GitLane`).
  - Target path selection (first match):
    1. Existing GitLane-owned `gitlane` in `/usr/local/bin`, `/opt/homebrew/bin`, or `~/.local/bin` (so status/update/uninstall always targets where it was installed).
    2. First existing, user-writable directory among `/usr/local/bin`, `/opt/homebrew/bin`.
    3. Fallback: `~/.local/bin/gitlane` (created on install).
  - Generated POSIX shim (`#!/bin/sh`, `# gitlane-cli-launcher`, `# target: <json-quoted-exe>`):
    - Invokes the executable directly rather than `open -a` (avoiding `open(1)` breaking `-- -dash-repo` or rejecting nonexistent paths before GitLane's recovery UI). LaunchServices (`open -a GitLane <path>` and Dock folder drops) remains supported separately via `RunEvent::Opened`.
    - If any argument before `--` is `-h`, `--help`, `-V`, or `--version`, `exec '<single-quoted-exe>' "$@"` so output prints synchronously in the terminal.
    - Otherwise: `nohup '<single-quoted-exe>' "$@" >/dev/null 2>&1 &` so the terminal prompt returns immediately while cold starts open the GUI and warm starts forward `(args, cwd)` to the running instance via `tauri-plugin-single-instance`.
- **Linux (release):**
  - Target directory: `$XDG_BIN_HOME` if non-empty and absolute, else `~/.local/bin`.
  - Target executable: `$APPIMAGE` env var if present and non-empty, else `current_exe()`.
  - Generated POSIX shim (`#!/bin/sh`, `# gitlane-cli-launcher`, `# target: <json-quoted-target>`):
    - Identical POSIX shim template as macOS: synchronous `exec '<single-quoted-target>' "$@"` for `-h`/`--help`/`-V`/`--version` before `--`, otherwise detached `nohup '<single-quoted-target>' "$@" >/dev/null 2>&1 &`.
- **Windows (release):**
  - Target file: `%LOCALAPPDATA%\GitLane\bin\gitlane.cmd`.
  - Generated batch shim (`@echo off`, `setlocal DisableDelayedExpansion`, `REM gitlane-cli-launcher`, `REM target: <json-quoted-exe>`, `REM path-managed: true|false`):
    - For `-h`/`--help`/`-V`/`--version` before `--`, invoke `"<cmd-escaped-exe>" %*` synchronously (with `prepare_cli_stdout()` attaching to the parent console when stdout is not redirected).
    - Otherwise: `start "" "<cmd-escaped-exe>" %*` so the terminal returns immediately while the running instance receives the forwarded path via `tauri-plugin-single-instance`.
  - User `PATH` ownership & management:
    - On install: check whether `%LOCALAPPDATA%\GitLane\bin` is already in `HKCU\Environment\Path` (case-insensitive segment check). If absent, append it, broadcast `WM_SETTINGCHANGE` (`Environment`) via `SendMessageTimeoutW`, and write `REM path-managed: true` into the shim. If already present before first install, leave `Path` untouched and write `REM path-managed: false`. When updating an existing owned shim (`needsUpdate`), preserve its existing `path-managed` flag (or set `true` if GitLane had to re-add a missing segment).
    - On uninstall: remove only the owned `gitlane.cmd`, and remove `%LOCALAPPDATA%\GitLane\bin` from `HKCU\Environment\Path` (+ broadcast `WM_SETTINGCHANGE`) **only** when the owned shim recorded `REM path-managed: true`. Pre-existing user `PATH` entries are never removed.

**Literal escaping, metadata & conflict rules:**
- **POSIX escaping:** Single-quote literal escaping (`'` → `'\''`, wrapped in `'...'`) for the executable path in shims and for arbitrary directory paths in `pathHint` (using `export PATH="$HOME/.local/bin:$PATH"` only when the target dir is literally `$HOME/.local/bin`, otherwise `export PATH='<single-quoted-dir>':"$PATH"`). Reject executable paths containing `\0`, `\r`, or `\n`.
- **Windows batch escaping:** Emit `setlocal DisableDelayedExpansion` (preventing `!var!` expansion), escape every `%` as `%%` inside `"..."` (preventing `%VAR%` expansion), and reject executable paths containing `\0`, `\r`, `\n`, or `"`.
- **Metadata encoding:** Encode `# target:` / `REM target:` values with `serde_json::to_string(&target)` and decode with `serde_json::from_str::<String>` so target comparison is exact regardless of spaces, quotes, or backslashes.
- **Ownership & conflict:** The build's ownership marker (`# gitlane-cli-launcher` / `REM gitlane-cli-launcher` in release; `-dev` suffix in debug) MUST appear in the first 4 lines of an existing file for GitLane to consider it owned.
- If a file exists at the target path without the matching marker: `status()` returns `state: "conflict"`, and both `install()` and `uninstall()` return an error without touching the file.
- If an owned file exists whose decoded target differs from the current resolved target: `status()` returns `state: "needsUpdate"`.
- `onPath: bool` checks whether the target directory appears in the user's effective `PATH` (`crate::shell::path()` on Unix, `HKCU\Environment\Path` + process `PATH` on Windows). When `onPath` is false, `status()` also provides the escaped `pathHint` for the UI to display.

### D3. Four-layer IPC contract + `LOCAL_ONLY` + typed event

Mirror `external_editors` (`commands/external_editors.rs` + `src/lib/api/externalEditors.ts`):

| Layer | File | Addition |
| --- | --- | --- |
| 1. Impl | `src-tauri/src/cli_launcher/{mod,shim,unix,windows}.rs` | `status()`, `install()`, `uninstall()` (`#[cfg(feature = "desktop")]`) |
| 2. Commands + Handler | `src-tauri/src/commands/cli_launcher.rs` + `src-tauri/src/commands/mod.rs` + `src-tauri/src/lib.rs` | `cli_launcher_status`, `cli_launcher_install`, `cli_launcher_uninstall` (all `pub async fn` + `blocking(move \|\| ...)`), registered in `generate_handler!` |
| 3. Types + Event | `src-tauri/src/cli_launcher/mod.rs` + `src-tauri/src/events.rs` | `CliLauncherStatus` (`#[serde(rename_all = "camelCase")]`: `state`, `path`, `target`, `onPath`, `pathHint`), `CLI_LAUNCHER_CHANGED` (`"cli-launcher-changed"`) event with `CliLauncherChangedEvent { status: CliLauncherStatus }` |
| 4. TS API + Schema | `src/lib/api/cliLauncher.ts` + `src/lib/api/index.ts` + `src/lib/api/schemas/` + `src/lib/api/events.ts` | `cliLauncherApi` (`cliLauncherStatus`, `cliLauncherInstall`, `cliLauncherUninstall`) with zod schema + `assertEqual`; `CLI_LAUNCHER_CHANGED` event + schema; add `"cliLauncherApi"` to `API_OBJECTS` in `oxlint.config.ts` |
| Remote classification | `src-tauri/src/commands/registration_tests/remote_split.rs` | Add all 3 command names to `LOCAL_ONLY` |
| Test fixtures | `src/test/ipcFixtures.ts` + `src/lib/api/parseCoverage.test.ts` | Add `cli_launcher_status` / `cli_launcher_install` / `cli_launcher_uninstall` to mocks & parse coverage |

### D4. Frontend store, Settings → General section, and macOS app menu

- **Zustand store:** `src/store/cliLauncher.ts` (`useCliLauncher`, following `src/store/externalEditors.ts` — flat leaf store, no upward store imports):
  - Holds `status: CliLauncherStatus | null`, `loading: boolean`, `busy: boolean`, `error: string | null`.
  - Actions: `load()`, `install()`, `uninstall()`, `applyStatus(status)` (called by the `CLI_LAUNCHER_CHANGED` event listener).
- **UI component (`src/components/chrome/settings/cli-launcher/`):**
  - Folder module (`CliLauncherSection.tsx`, `index.ts`, `CliLauncherSection.test.tsx`) mounted inside the expanded body of `src/features/agents/CliAgentOpenCard.tsx` (Settings → AI Agents → Open from CLI & AI agents), keeping `CliAgentOpenCard.tsx` ~223 lines, well below the 400-line ceiling.
  - Loads status on mount when `isTauri`, listens to `CLI_LAUNCHER_CHANGED` to stay in sync with the macOS app menu, and renders:
    - Section header + concise description (`gitlane .`).
    - Status badge (`Installed`, `Not installed`, `Update available`, `Conflict`) and target path in monospace.
    - Primary action (`Install`, `Update`, or `Uninstall` — styled non-destructively / secondary for Uninstall per UI rules; disabled on `conflict` with explanation).
    - When `state === "installed" && !onPath && pathHint`: an inline hint box with the `PATH` export command and a Copy button.
  - Localized across all 6 locales (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`) under `settings.json` → `general.cliLauncher.*`.
- **macOS app menu (`src-tauri/src/quit_menu.rs`):**
  - Add `"Install \"gitlane\" Command Line Tool…"` (`id: "install-cli"`) to the `GitLane` app menu right below About (before Services).
  - On click, spawn a background thread (so the main thread never blocks) that runs `cli_launcher::install()`, emits `crate::events::CLI_LAUNCHER_CHANGED` with the refreshed `cli_launcher::status()`, and displays a native `app.dialog().message(...)` summarizing the result (installed path + `PATH` hint if needed, or conflict/error message).

### D5. Size-ceiling plan

- `src-tauri/src/lib.rs` (~385 lines, look band 251–400): adding 1 `mod`, 3 handler lines, and a 10-line single-instance block would push it to ~399 lines — right against the 400-line ceiling! Keep `lib.rs` comfortably under 385 lines by extracting the single-instance plugin builder helper into `launch_paths::single_instance_plugin()` (3 lines in `lib.rs`).
- `src-tauri/src/launch_paths.rs` (263 production lines + 247 test lines): +20 production lines for `single_instance_plugin()` and empty-paths focus in `deliver_open_paths` (~283 production lines, well under 400).
- `src-tauri/src/quit_menu.rs` (129 lines): +35 lines (~164 lines, well under 250).
- `src-tauri/src/cli_launcher/{mod,shim,unix,windows}.rs`: each file < 200 production lines.
- `src/components/chrome/settings/GeneralPanel.tsx` (220 lines): +2 lines (import + `<CliLauncherSection />`).
- `src/components/chrome/settings/cli-launcher/CliLauncherSection.tsx`: ~150 lines.

## Risks / Trade-offs

- **Linux PR CI does not execute macOS or Windows `#[cfg(...)]` code:** Keep shim generation, marker parsing, target extraction, and PATH-segment parsing/editing pure and platform-independent in `cli_launcher/shim.rs` (and pure helper fns in `unix.rs`) so `cargo test` on Linux CI verifies macOS `.app` shim generation, Linux AppImage shim generation, Windows `.cmd` shim generation, conflict detection, and `needsUpdate` detection.
- **macOS `quit_menu.rs` and `tauri-plugin-single-instance` release path need real macOS verification:** Include explicit manual verification tasks for both `bun run tauri dev` (Settings IPC + install/uninstall round-trip) and a release build (`gitlane .` cold start, warm focus/open, `--help`/`--version`, and macOS app menu install).
- **Windows `PATH` changes apply to new terminals, not already-open shells:** Surface a concise note in the UI (or tooltip/description) that newly opened terminals pick up `gitlane` immediately.
- **App moved or updated on macOS/Linux:** Because the shim embeds `# target: <path>`, moving `GitLane.app` or switching AppImage paths causes `status()` to report `needsUpdate`, giving the user a one-click Update button.
