# Proposal

## Why

GitLane already accepts positional repository paths at launch and macOS `open -a GitLane <path>` requests (`platform/cli-open`, shipped in `v2.10.0`), but users still have no `gitlane` command on `PATH` and direct CLI invocations on Windows, Linux, or macOS spawn a second app window when GitLane is already running (GitHub #771). Adding an in-app installable `gitlane` command-line launcher (Settings → AI Agents → Open from CLI & AI agents on all platforms + macOS app menu item) paired with release-only single-instance forwarding delivers the `gitlane .` workflow out of the box on macOS, Linux, and Windows.

Jira: none (GitHub #771; completes the single-instance half of deferred follow-up GL-50, while deep-link URL schemes stay deferred).

## What Changes

- **Release-only single-instance forwarding (`tauri-plugin-single-instance`):** Register `tauri-plugin-single-instance` in `src-tauri/src/lib.rs` behind `#[cfg(not(debug_assertions))]` (after the `GIT_ASKPASS`, `SSH_ASKPASS`, `--help`/`-h`, and `--version`/`-V` early exits) so invoking `gitlane .` or `GitLane /path/to/repo` while a release instance is running forwards normalized paths into `launch_paths::deliver_open_paths`, focuses/unminimizes the existing window, and opens the repository without launching a duplicate process. Debug builds (`bun run tauri dev`) remain isolated from an installed release app.
- **Cross-platform `gitlane` CLI launcher installer (`src-tauri/src/cli_launcher/`):**
  - **macOS:** Writes an executable `gitlane` POSIX shell shim carrying a GitLane ownership marker (`# gitlane-cli-launcher`) into the first writable standard `PATH` directory (`/usr/local/bin`, `/opt/homebrew/bin`, or `~/.local/bin`, creating `~/.local/bin` if needed), targeting the app binary (`<bundle>/Contents/MacOS/GitLane` or `current_exe()`). The shim runs `-h`/`--help`/`-V`/`--version` synchronously and launches repo/argument invocations detached directly against the executable so GitLane's own `parse_cli_args` grammar (`--`, `-dash-repo`, nonexistent-path recovery, relative paths) and `tauri-plugin-single-instance` forwarding work identically across cold and warm starts, while macOS LaunchServices (`open -a GitLane <path>` and Dock drops) continues to work via `RunEvent::Opened`.
  - **Linux:** Writes an executable `gitlane` POSIX shell shim carrying `# gitlane-cli-launcher` into `$XDG_BIN_HOME/gitlane` (when set) or `~/.local/bin/gitlane`, resolving `$APPIMAGE` when running from an AppImage or `current_exe()` otherwise, forwarding `--help`/`--version` synchronously and launching repo opens detached.
  - **Windows:** Writes a `gitlane.cmd` shim carrying `REM gitlane-cli-launcher` into `%LOCALAPPDATA%\GitLane\bin\gitlane.cmd` targeting `current_exe()`, records whether GitLane added `%LOCALAPPDATA%\GitLane\bin` to `HKCU\Environment\Path` (`REM path-managed: true|false`), broadcasts `WM_SETTINGCHANGE`, and on uninstall removes that `PATH` entry only when GitLane added it. Also attaches to the parent console (`AttachConsole(ATTACH_PARENT_PROCESS)`) before printing `--help`/`--version` in release GUI-subsystem builds while preserving redirected stdout.
  - **Ownership, escaping & debug isolation:** Install refuses to overwrite an unmanaged file at the target path (reporting `conflict`), detects stale shims whose recorded target differs from the current executable (`needsUpdate`), and uninstall refuses to remove any file lacking the GitLane ownership marker. Generated shims and copyable `PATH` snippets use platform-specific literal escaping (POSIX single-quoting; Windows `DisableDelayedExpansion` + `%%` escaping) so paths with spaces or shell metacharacters cannot expand. Debug builds (`bun run tauri dev`) target an isolated dev launcher (`gitlane-dev` / distinct dev marker, optionally under `GITLANE_CLI_LAUNCHER_DIR`) so development verification can never overwrite or delete a release `gitlane` launcher.
- **Three `LOCAL_ONLY` IPC commands + one typed backend event:**
  - `cli_launcher_status`, `cli_launcher_install`, `cli_launcher_uninstall` (async + `blocking()`), plus typed event `cli-launcher-changed` so the macOS menu action keeps an open Settings modal in sync.
- **Settings → AI Agents (`CliAgentOpenCard` → `CliLauncherSection`) + macOS app menu item:**
  - Add a **Command Line Tool** section inside the expanded **Open from CLI & AI agents** card in Settings → AI Agents showing install state (`Installed`, `Not installed`, `Update available`, `Conflict`), target path, an advisory `PATH` snippet when the install directory is not yet on the user's login-shell `PATH`, and Install / Update / Uninstall controls. Localize all user-facing strings across all 6 shipped locales (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`).
  - Add an **Install `gitlane` Command Line Tool…** item to the macOS `GitLane` app menu (`quit_menu.rs`) that installs/updates the launcher, surfaces a native result dialog, and emits `cli-launcher-changed`.
- **Documentation & plugin decision record:** Update `docs/tauri-plugin-decisions.md` for `tauri-plugin-single-instance` (moving it from Deferred to Installed with release-only isolation rationale) and document `gitlane .` / `open -a GitLane .` in `README.md`.

## Capabilities

### New Capabilities

_(none — extends the existing `platform/cli-open` capability)_

### Modified Capabilities

- `platform/cli-open`: Add release-build single-instance CLI path forwarding across macOS, Linux, and Windows; add cross-platform `gitlane` CLI launcher status/install/uninstall behavior with ownership-marker safety; and expose CLI launcher controls inside Settings → AI Agents → Open from CLI & AI agents and the macOS app menu.

## Non-goals

- Custom URL schemes (`gitlane://`) or `tauri-plugin-deep-link` (remain deferred under GL-50).
- Privilege escalation (`sudo`, `osascript` admin prompts, or UAC) to write into root-owned system directories like `/usr/bin` or non-writable `/usr/local/bin`.
- Homebrew Cask packaging or NSIS/`.deb`/`.rpm` installer-level `PATH` hooks (separate distribution work tracked under GL-97 / `docs/distribution.md`).
- Adding new CLI subcommands or flags beyond the existing positional `[PATH ...]`, `--`, `-h`/`--help`, and `-V`/`--version`.
- Touching `gitlane-agent` (`--no-default-features --features agent`) or `src-tauri/src/git/`.

## Impact

- **Processes touched:** Rust backend (`src-tauri/`), IPC (3 new `LOCAL_ONLY` commands + 1 new typed event), React/TypeScript frontend (`src/`), and docs (`docs/tauri-plugin-decisions.md`, `README.md`).
- **New native dependency:** `tauri-plugin-single-instance = "2"` in `src-tauri/Cargo.toml` (desktop feature only; no JS package, no `capabilities/default.json` permission, no CSP change). Recorded in `docs/tauri-plugin-decisions.md`.
- **Existing patterns to copy:**
  - Non-git desktop domain + IPC + Zustand store: `src-tauri/src/external_editors/` + `src-tauri/src/commands/external_editors.rs` + `src/lib/api/externalEditors.ts` + `src/store/externalEditors.ts`.
  - Settings → General sub-section: `src/components/chrome/settings/commit-nodes/` mounted inside `src/components/chrome/settings/GeneralPanel.tsx`.
  - macOS app menu item + native dialog: `src-tauri/src/quit_menu.rs`.
  - Event emission + frontend sync: `src-tauri/src/events.rs` ↔ `src/lib/api/events.ts` (`OPEN_PATHS_REQUESTED`).
- **Secrets / auth / IPC risk:** Low and strictly contained.
  - `cli_launcher_status`, `cli_launcher_install`, and `cli_launcher_uninstall` accept no user-entered secrets, take no arbitrary user-supplied filesystem paths (install targets are computed strictly from OS conventions and `current_exe()`), and are classified `LOCAL_ONLY`.
  - `GIT_ASKPASS` and `SSH_ASKPASS` checks remain first in `src-tauri/src/lib.rs::run()` before both CLI parsing and `tauri-plugin-single-instance`, so askpass helper invocations never lock or forward credentials.
  - Only `approve_https_credential`, `save_provider_token`, and `answer_ssh_prompt` remain permitted to receive user-entered secrets.
