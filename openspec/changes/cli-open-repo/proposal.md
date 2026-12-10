# Proposal

## Why

GitLane currently opens local repositories only through the native folder picker (`open_repo` via `@tauri-apps/plugin-dialog`) or persisted `localStorage` tabs and recents. Launching GitLane directly onto a disposable test repository during development or automated GUI testing (for example via `bun run tauri dev -- -- /tmp/qa-repo`) requires driving the macOS `NSOpenPanel` and typing long paths across multiple round-trips, and everyday terminal or Finder/editor workflows (`GitLane .`, `GitLane /home/user/repo`, `open -a GitLane /home/user/repo`) have no direct entry point.

There is no Jira issue for this yet.

## What Changes

- **CLI path arguments on desktop launch:** Accept one or more positional filesystem paths (`GitLane [path ...]`, `GitLane -- -leading-dash-repo`, and `bun run tauri dev -- -- /tmp/qa-repo`), resolving relative paths against the caller's working directory before Tauri starts.
- **Safe flag and askpass handling:** Keep `GIT_ASKPASS` (`git::credential_bridge::is_askpass_invocation()`) and `SSH_ASKPASS` (`remote::askpass::is_invocation()`) checks first in `run()` before any CLI parsing. Handle `--version`/`-V` and `--help`/`-h` cleanly before Tauri boots, honour `--` as the end-of-options terminator, and safely ignore unrecognized OS/WebKit/LaunchServices flags (such as macOS `-psn_*` or `-NS*`/`-Apple*` flag+value pairs) instead of mistaking them for paths.
- **macOS `open -a GitLane <path>` & Dock folder open:** Switch `lib.rs` to `.build(...).run(|app, event| ...)` and handle `RunEvent::Opened { urls }` on macOS for `file://` URLs (ignoring non-`file:` schemes), paired with a merged `src-tauri/Info.plist` declaring `public.folder` with `LSHandlerRank: Alternate` so `open -a GitLane /home/user/repo` works on both cold start and an already-running `.app` instance without displacing Finder.
- **Managed queue + IPC handoff (`take_launch_paths` + `open-paths-requested`):** Buffer launch-time CLI and cold-start `RunEvent::Opened` paths in Rust managed state (`LaunchPathsState`), drain them once via the new `LOCAL_ONLY` command `take_launch_paths`, and push warm-instance macOS `RunEvent::Opened` paths over a new typed backend event `open-paths-requested` (focusing the main window).
- **Startup handoff with session restore (`restoreSession.ts`):** When launch paths are present, still probe and heal persisted tabs (`recentsStatus`) so existing open tabs are preserved, but skip auto-opening `lastPath` and focus the launch-supplied repository instead — including on a fresh profile with empty `localStorage`. Subdirectories, files inside a repo, and linked worktrees resolve cleanly to their canonical repository/worktree root and deduplicate against already-open tabs; non-repo folders and nonexistent paths land on the existing `MissingRepoScreen` recovery flow (including "Initialize as git repo" for non-repo folders) rather than inventing a new modal.
- **Warm-instance dirty-editor protection:** Incoming `open-paths-requested` events route active-tab switches through `guardDirtyFileView` so an external `open -a` never silently discards an unsaved in-app file edit.
- **Single-instance decision (`tauri-plugin-single-instance`):** Explicitly **deferred** to the existing GL-50 follow-up (single-instance + deep-link). Evaluated against `docs/tauri-plugin-decisions.md`: adopting it now would add a new plugin/crate and lock globally on `space.gitlane.desktop`, breaking isolated `bun run tauri dev -- -- /tmp/qa-repo` and automated QA launches whenever an installed `GitLane.app` is already running. Meanwhile, macOS `open -a GitLane <path>` already forwards to the running `.app` natively via LaunchServices + `RunEvent::Opened`, and the `LaunchPathsState` + `open-paths-requested` seam introduced here lets GL-50 plug single-instance forwarding in later with no frontend changes.

## Capabilities

### New Capabilities

- `platform/cli-open`: Desktop CLI path argument parsing, relative-path and file-to-parent resolution, `--` / `--version` / `--help` / OS-flag handling, askpass helper non-interference, and macOS `RunEvent::Opened` (`file://` URL) intake.

### Modified Capabilities

- `chrome/repo-tabs`: Launch-supplied and OS-opened paths take focus over persisted `lastPath` during startup restore while preserving existing open tabs, support fresh empty-storage launches and multi-path opens, land invalid single targets on the existing missing-repo recovery screen, and respect the dirty-editor guard on warm-instance opens.

## Non-goals

- Adding `tauri-plugin-single-instance` or single-instance forwarding for direct binary CLI invocations on Linux/Windows/macOS (deferred to GL-50 alongside deep-link handling and dev/release lock isolation).
- Registering custom URL schemes (`gitlane://`) or deep links (deferred to GL-50).
- Shipping a separate `gitlane` shell-PATH installer, Homebrew cask wrapper, or Finder/Explorer context-menu shell extension (separate packaging/distribution work).
- Adding CLI subcommands or flags beyond positional `[path ...]`, `--`, `--version`/`-V`, and `--help`/`-h` (e.g., no `--branch`, `--commit`, `--new-window`, or `--diff` flags).
- Adding folder drag-and-drop onto the webview (`dragDropEnabled` remains `false` in `tauri.conf.json`).
- Changing `gitlane-agent` (`--features agent`) CLI behavior, which remains `--version` + stdio protocol only.

## Impact

- **Process:** Rust backend, IPC (one new `LOCAL_ONLY` command + one new typed backend event), and React/TypeScript frontend. Zero new Rust crates, zero new Tauri plugins, zero new npm/bun packages, and no changes to `capabilities/default.json` or CSP.
- **Existing patterns to copy:**
  - Managed-state pull + typed event pair: `SshPrompts` (`src-tauri/src/remote/askpass.rs`) + `list_ssh_prompts` (`src-tauri/src/commands/remote.rs`) + `SSH_PROMPT` (`src-tauri/src/events.rs` ↔ `src/lib/api/events.ts`) + `useRemoteSessionEvents` (`src/hooks/useRemoteSessionEvents.ts`).
  - macOS window unminimize/focus: `src-tauri/src/quit_menu.rs`.
  - Startup restore & tab opening: `src/store/repoTab/restoreSession.ts`, `src/store/repoLifecycleActions.ts`, `src/store/guardedExits.ts`.
- **Affected modules:**
  - Rust: new `src-tauri/src/launch_paths.rs` (`desktop`-only), `src-tauri/src/lib.rs`, `src-tauri/src/commands/repo.rs`, `src-tauri/src/events.rs`, `src-tauri/src/commands/registration_tests/remote_split.rs`, `src-tauri/src/commands/registration_tests/runtime.rs`, and new `src-tauri/Info.plist`.
  - Frontend: `src/lib/api/git/repo.ts`, `src/lib/api/events.ts`, `src/store/repoTypes/views.ts`, `src/store/repoTypes/actions.ts`, `src/store/repo.ts`, `src/store/repoTab/restoreSession.ts`, `src/store/repoTab/openLaunchPaths.ts` (new helper to keep `restoreSession.ts` well under ceiling), `src/store/repoTabActions.ts`, `src/app-shell/useAppBootstrap.ts`, and `src/test/ipcFixtures.ts`.
- **Secrets / auth / IPC risk:** Low and explicitly contained.
  - `take_launch_paths` takes no parameters and returns only local filesystem path strings; it is classified `LOCAL_ONLY` and never touches credentials, tokens, or remote hosts.
  - `git::credential_bridge::is_askpass_invocation()` and `remote::askpass::is_invocation()` remain the very first checks in `run()`, so `GIT_ASKPASS` / `SSH_ASKPASS` helper processes never enter CLI parsing or Tauri initialization, and no credential ever enters argv, state, events, or logs.
  - Only `approve_https_credential`, `save_provider_token`, and `answer_ssh_prompt` remain permitted to receive user-entered secrets.
  - macOS `RunEvent::Opened` strictly checks `url.scheme() == "file"` before calling `Url::to_file_path()` so non-file URLs cannot reach path resolution or OS openers.
