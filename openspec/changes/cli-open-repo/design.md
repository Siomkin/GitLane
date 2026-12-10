# Design

## Context

See `proposal.md` for motivation and scope. Today, `src-tauri/src/lib.rs` calls `tauri::Builder::default()...run(tauri::generate_context!())` without inspecting `std::env::args_os()` or handling `RunEvent::Opened`. In the frontend, `useAppBootstrap` invokes `useRepo.getState().restoreSession()`, which returns immediately when `sessionRestorePhase !== Pending` — and `initialSessionRestorePhase(openPaths, lastPath)` starts as `Complete` whenever `localStorage` has no persisted session. Every repository open funnels through `loadRepo` (`src/store/repoLifecycleActions.ts`) → `api.openRepo` → `git::read::summary_classified` (libgit2 `Repository::discover` / `open_ext`), which already canonicalizes subdirectories and linked worktrees and routes `notARepository` / `missingPath` failures to `MissingRepoScreen`.

**Engine choice:** Not a new git read/write/forge engine — this is desktop app-lifecycle plumbing (`#[cfg(feature = "desktop")]`), delegating actual repository discovery and summary reads to the existing libgit2 read engine (`open_repo` → `git::read::summary_classified`). `src-tauri/src/git/` stays untouched and Tauri-free, and the `agent` build (`--no-default-features --features agent`) stays untouched.

## Goals / Non-Goals

**Goals:**
- Deliver CLI path arguments (`GitLane [path ...]`, `bun run tauri dev -- -- /tmp/qa-repo`) and macOS `RunEvent::Opened` `file://` URLs to the frontend **exactly once**, with zero race conditions between cold start and warm start.
- Keep `GIT_ASKPASS` and `SSH_ASKPASS` helper invocations completely isolated from CLI parsing.
- Preserve persisted open tabs on startup while letting launch-supplied paths win focus over `lastPath`, including on a fresh profile with empty `localStorage`.
- Respect the dirty-editor guard (`guardDirtyFileView`) on warm-instance external open requests.
- Keep `docs/tauri-plugin-decisions.md` untouched (zero new crates, plugins, JS packages, capabilities, or CSP changes) while leaving a clean seam for GL-50 (`tauri-plugin-single-instance`).

**Non-Goals:**
- Adopting `tauri-plugin-single-instance` or custom URL schemes (deferred to GL-50; see D5).
- Adding a CLI parser crate such as `clap` (hand-written ~70-line parser over `OsString` avoids binary/compile bloat and handles macOS LaunchServices flags directly).
- Changing `open_repo`'s libgit2 discovery contract or adding a new non-repo modal (reuse `MissingRepoScreen`, including GL-153 "Initialize as git repo").

## Decisions

### D1. Pure desktop-only `src-tauri/src/launch_paths.rs` module and CLI argument grammar

All CLI parsing, path normalization, `file://` URL extraction, and queue state live in a new `#[cfg(feature = "desktop")]` module `src-tauri/src/launch_paths.rs` (keeping `lib.rs` lean and keeping `src-tauri/src/git/` Tauri-free).

**Startup order in `src-tauri/src/lib.rs::run()`:**
1. `git::credential_bridge::is_askpass_invocation()` → `respond_to_askpass(); return;` (unchanged, MUST stay first).
2. `remote::askpass::is_invocation()` → `respond();` (unchanged, MUST stay second).
3. `launch_paths::parse_cli_args(std::env::args_os().skip(1), &cwd)`:
   - Returns `CliAction::PrintVersion` (prints `GitLane <CARGO_PKG_VERSION>` and returns before Tauri builds), `CliAction::PrintHelp` (prints `Usage: GitLane [--] [PATH ...]` and returns), or `CliAction::Launch(Vec<String>)`.
   - Before a `--` token:
     - `--version` / `-V` → `PrintVersion` (only when no `--` has been seen).
     - `--help` / `-h` → `PrintHelp`.
     - `--` → switch to literal-paths mode so every subsequent token is treated as a path (enabling `GitLane -- -dash-repo`, aligned with `platform/security`).
     - macOS Cocoa/LaunchServices two-token defaults flags (`-NS*` / `-Apple*` without `=`, e.g., `-NSDocumentRevisionsDebugMode YES`, `-AppleLanguages (en)`): skip the flag **and** its following value token (if that following token does not itself start with `-`) so `YES` is never resolved as `./YES`.
     - Any other token starting with `-` (e.g., `-psn_0_12345`, `--remote-debugging-port=9222`, WebKit/Tauri flags): ignore silently so desktop launchers and dev runners never fail GUI startup.
   - Path normalization (`normalize_path(raw: &OsStr, cwd: &Path) -> Option<String>`):
     - Skip empty strings.
     - Join relative paths onto `cwd`, then lexically collapse `.` and `..` components (`Component::CurDir` / `Component::ParentDir`) without calling `fs::canonicalize` — this preserves nonexistent paths so the user sees a clear recovery screen instead of a silent drop, and avoids Windows `\\?\` verbatim UNC prefixes.
     - If the normalized path is an existing regular file (`path.is_file()`), map it to `path.parent()` so `GitLane README.md` opens the enclosing repository.
     - Convert via `to_str()` (skipping non-UTF-8 paths safely) and deduplicate while preserving first-seen order.

*Alternatives considered:*
- **`clap` / `tauri-plugin-cli`**: Rejected — pulls extra dependencies, rejects unknown OS/WebKit flags by default unless configured with fragile allow-external rules, and `tauri-plugin-cli` adds a plugin we do not need (per `docs/tauri-plugin-decisions.md`).
- **`fs::canonicalize`**: Rejected — fails on nonexistent paths (breaking typo recovery) and produces `\\?\C:\...` verbatim paths on Windows that break git/tab-identity string matching. `git::read::summary` already returns libgit2's canonical workdir path on open, and `publishRepoSwitch` deduplicates on `summary.path`.

### D2. Race-free cold-start vs warm-start delivery (`LaunchPathsState` + `take_launch_paths` + `OPEN_PATHS_REQUESTED`)

Copy the `SshPrompts` + `list_ssh_prompts` + `SSH_PROMPT` pattern (`src-tauri/src/remote/askpass.rs`, `src-tauri/src/commands/remote.rs`, `src/hooks/useRemoteSessionEvents.ts`), with an explicit `frontend_ready` latch so cold-start and warm-start paths are delivered **exactly once**:

```rust
#[derive(Default)]
pub struct LaunchPathsState {
    inner: Mutex<LaunchPathsInner>,
}

struct LaunchPathsInner {
    pending: Vec<String>,
    frontend_ready: bool,
}
```

- `LaunchPathsState::with_initial(paths)` initializes `pending = paths, frontend_ready = false` and is registered with `.manage(...)` in `lib.rs`.
- `take_pending(&self) -> Vec<String>` locks `inner`, sets `frontend_ready = true`, and returns `std::mem::take(&mut inner.pending)`.
- `push_or_emit_paths(&self, paths: Vec<String>) -> Option<Vec<String>>` locks `inner`:
  - If `!frontend_ready`: appends deduplicated paths to `pending` and returns `None` (the booting frontend will drain them atomically).
  - If `frontend_ready`: returns `Some(paths)` so the caller emits `crate::events::OPEN_PATHS_REQUESTED` with `OpenPathsRequestedEvent { paths }` and unminimizes/focuses `"main"` (mirroring `quit_menu.rs`).
- On the frontend (`useAppBootstrap` / `restoreSession`):
  1. Register `listenTyped(OPEN_PATHS_REQUESTED, openPathsRequestedEventSchema, ...)` and **await** its registration promise before calling `api.takeLaunchPaths()`.
  2. Call `api.takeLaunchPaths()` inside `restoreSession`.
  - Any path arriving before step 2 is buffered and drained once by `take_launch_paths`; any path arriving after step 2 sees `frontend_ready == true` and an already-registered listener, so it is emitted once and never buffered.
  - A React StrictMode double-mount or dev reload sees `pending == []` and never re-opens stale launch arguments.

**Linux CI & clippy check for `events.rs`:** `events::tests::every_declared_event_is_emitted` scans `src-tauri/src/**/*.rs` for `crate::events::OPEN_PATHS_REQUESTED`. Place the emit helper (`deliver_open_paths(app: &AppHandle, paths: Vec<String>)`) in `src-tauri/src/launch_paths.rs` behind `#[cfg(target_os = "macos")]` (or call it from a unit-tested/platform-gated helper) so `crate::events::OPEN_PATHS_REQUESTED` is always present in source for the parity test while producing zero `dead_code` warnings under `cargo clippy --all-targets --all-features -- -D warnings` on Linux CI.

### D3. Four-layer IPC contract + remote split + event parity

One new command and one new event, kept in lockstep:

| Layer | File | Addition |
| --- | --- | --- |
| 1. Impl | `src-tauri/src/launch_paths.rs` | `CliAction`, `parse_cli_args`, `normalize_path`, `parse_file_urls`, `LaunchPathsState`, `deliver_open_paths` (`#[cfg(feature = "desktop")]`) |
| 2. Command + Handler | `src-tauri/src/commands/repo.rs` + `src-tauri/src/lib.rs` | `#[cfg(feature = "desktop")] #[tauri::command] pub async fn take_launch_paths(state: tauri::State<'_, LaunchPathsState>) -> Result<Vec<String>, CommandError> { boundary(Ok::<_, CommandError>(state.take_pending())) }` + `commands::repo::take_launch_paths` in `generate_handler!` + `.manage(LaunchPathsState::with_initial(initial_paths))` |
| 3. Types & Event | `src-tauri/src/events.rs` | `pub const OPEN_PATHS_REQUESTED: &str = "open-paths-requested";` (in `ALL`) + `OpenPathsRequestedEvent { pub(crate) paths: Vec<String> }` (`#[serde(rename_all = "camelCase")]`) |
| 4. TS API & Event | `src/lib/api/git/repo.ts` + `src/lib/api/events.ts` | `takeLaunchPaths: async () => parse(z.array(z.string()), await invoke("take_launch_paths"), "take_launch_paths")` + `OPEN_PATHS_REQUESTED`, `OpenPathsRequestedEvent`, `openPathsRequestedEventSchema`, `assertEqual` |
| Remote classification | `src-tauri/src/commands/registration_tests/remote_split.rs` | Add `"take_launch_paths"` to `LOCAL_ONLY` |
| Runtime mock test | `src-tauri/src/commands/registration_tests/runtime.rs` | `.manage(LaunchPathsState::default())` + register & invoke `commands::repo::take_launch_paths` |
| Test fixture | `src/test/ipcFixtures.ts` | Add `"take_launch_paths"` to `LIST_READS` so existing store tests resolve `[]` |

**Thread placement:** `take_launch_paths` is declared `pub async fn` returning `boundary(Ok::<_, CommandError>(state.take_pending()))` — matching `list_ssh_prompts` in `commands/remote.rs`. It performs only a nanosecond in-memory mutex drain (no blocking I/O), satisfies `thread_placement.rs` without expanding `SYNC_BY_DESIGN`, and passes `no_command_returns_a_string_error` via `boundary()`.

### D4. macOS `open -a GitLane <path>` and `src-tauri/Info.plist`

- Switch `lib.rs` from `.run(tauri::generate_context!())` to `.build(tauri::generate_context!()).expect(...)` followed by `.run(|app, event| { ... })`.
- Inside the run callback under `#[cfg(target_os = "macos")]`: match `tauri::RunEvent::Opened { urls }`, filter strictly to `url.scheme() == "file"` before calling `url.to_file_path().ok()`, normalize regular files to parent directories, deduplicate, and call `launch_paths::deliver_open_paths(app, paths)`.
- Add `src-tauri/Info.plist` (which Tauri merges into the generated bundle plist automatically) declaring `CFBundleDocumentTypes` for `public.folder` with `CFBundleTypeRole = Viewer` and `LSHandlerRank = Alternate` so macOS LaunchServices accepts `open -a GitLane /home/user/repo` and Dock folder drops without claiming default ownership over Finder.

### D5. Single-instance evaluation (`tauri-plugin-single-instance`) — Deferred to GL-50

Checked `docs/tauri-plugin-decisions.md`: `Single Instance` is currently **Deferred with Deep Link (GL-50)**.

We evaluated adding `tauri-plugin-single-instance` here vs deferring it:
- **Why deferred:**
  1. `tauri-plugin-single-instance` uses a single global lock keyed by `tauri.conf.json`'s `identifier` (`space.gitlane.desktop`). While a developer has the installed `GitLane.app` open, running `bun run tauri dev -- -- /tmp/qa-repo` or an isolated `cua-driver` GUI test would immediately exit and hijack the live app unless single-instance is gated off in debug builds or a separate dev identifier is introduced (which impacts keychain/app-data/window-state).
  2. Avoiding a new plugin keeps `Cargo.toml`, `capabilities/default.json`, and `docs/tauri-plugin-decisions.md` unchanged.
  3. On macOS, `open -a GitLane /home/user/repo` already routes to the running `.app` via LaunchServices + `RunEvent::Opened` with zero plugins.
- **Known limitation accepted for now:** Direct binary invocation (`GitLane /home/user/repo` on Linux/Windows, or direct binary exec on macOS) while an instance is already running launches a second window/process (sharing `localStorage` if both are release builds).
- **Clean follow-up seam:** When GL-50 adopts `tauri-plugin-single-instance` (registered first in `Builder`, after the askpass checks, and with a dev-isolation policy), its callback `|app, args, cwd|` will call `launch_paths::parse_cli_args(args.into_iter().skip(1), Path::new(&cwd))` and feed directly into `launch_paths::deliver_open_paths(app, paths)` with no frontend changes.

### D6. Frontend startup handoff, Zustand store, and warm-instance opens

**Zustand store:** `useRepo` (`src/store/repo.ts`, `src/store/repoTab/`). No new store; uses `useUi.getState().showToast` inside actions for multi-path partial errors (never a reactive subscription).

1. **Empty-storage cold start (`src/store/repoTypes/views.ts` & `src/store/repo.ts`):**
   - Extend `initialSessionRestorePhase(openPaths, lastPath, checkLaunchPaths = false)`: returns `Pending` if `lastPath || openPaths.length > 0 || checkLaunchPaths`, else `Complete`.
   - `repo.ts` passes `isTauri` as `checkLaunchPaths` so Tauri launches always check `take_launch_paths()` before showing onboarding, while plain browser / existing node tests (`initialSessionRestorePhase([], null)`) keep returning `Complete`.
2. **Listener ordering (`src/app-shell/useAppBootstrap.ts`):**
   - Register `listenTyped(OPEN_PATHS_REQUESTED, openPathsRequestedEventSchema, ...)` before triggering `restoreSession()` (when `isTauri`), awaiting the listener promise first so no warm `RunEvent::Opened` event can slip between `take_launch_paths` and subscription.
   - On `OPEN_PATHS_REQUESTED`, call a new `useRepo` action `openExternalPaths(event.paths)` — never raw `loadRepo` from a hook (preserving `guardedExits.test.ts`).
3. **Startup restore with launch paths (`src/store/repoTab/restoreSession.ts` + new `src/store/repoTab/openLaunchPaths.ts`):**
   - At the start of `restoreSession`, drain `launchPaths` via `api.takeLaunchPaths()` (catching and defaulting to `[]` if IPC is unavailable in non-Tauri browser dev).
   - Keep the existing `api.recentsStatus(restored)` probe intact so dead worktrees are pruned, missing standalone repos survive, and background tabs are refreshed and watched.
   - **Focus precedence:** If `launchPaths.length > 0` and `openIntent.current() === restoreIntent`:
     - Do **not** auto-open `persistedLast` (avoiding wasted libgit2/SSH work when a CLI path was explicitly requested); `persistedLast` stays in `openPaths` and is watched as a background tab if live and local.
     - Set `sessionRestorePhase = SESSION_RESTORE_PHASE.Opening` and delegate to `openLaunchPaths(set, get, launchPaths, { guarded: false })`.
   - **Single vs multi-path behavior (`openLaunchPaths.ts`):**
     - **Single path (`[p]`):** call `loadRepo(p)` directly (or `guardDirtyFileView(() => get().loadRepo(p))` when `guarded: true`). Valid repos/subdirectories/worktrees open cleanly and deduplicate via `summary.path`; `notARepository` and `missingPath` land on `MissingRepoScreen` (offering "Initialize as git repo" / "Remove" / "Retry" / "Locate…"), matching `pickAndOpen`.
     - **Multiple paths (`[p1, p2, ...]`):** probe each path with `api.openRepo(p)` in order, deduplicating canonical `summary.path` values:
       - If no path succeeds: fall back to opening `p1` via `loadRepo(p1)` (guarded if warm) so the user sees the recovery screen for the first target.
       - If one or more succeed: record non-primary valid repos into `openPaths` (using `groupedInsertIndex`), `tabInfoByPath`, `recents`, `persistSession` / `persistTabInfo` / `persistRecents`, and start `watchRepo` on each local background tab; toast any failed sibling paths via `useUi.getState().showToast`; then focus the **first** valid repository's canonical path via `loadRepo` (wrapped in `guardDirtyFileView` when `guarded: true`, so a dirty editor draft prompts before switching active tabs!).
4. **Dev-mode invocation:**
   - Verified against Tauri v2 CLI docs: `bun run tauri dev -- -- /tmp/qa-repo` forwards arguments after the second `--` directly to the compiled `GitLane` binary (`tauri dev -- [cargoArgs] -- [appArgs]`).

### D7. Size-ceiling plan

- `src-tauri/src/lib.rs` (352 lines, look band 251–400): keep additions to ~15 lines (module decl, CLI check, `.manage(...)`, handler entry, `.build().run(...)` delegating to `launch_paths::handle_run_event`). Stays well under 400.
- `src-tauri/src/commands/repo.rs` (223 lines): +12 lines for `take_launch_paths` (~235 lines).
- `src-tauri/src/launch_paths.rs` (new): ~180 lines production + co-located `mod tests` (scored separately by `check-file-sizes.mjs`).
- `src/store/repoTab/restoreSession.ts` (226 lines, look band 201–400): keep additions to ~20 lines by putting `openLaunchPaths` / `openExternalPaths` in a new sibling `src/store/repoTab/openLaunchPaths.ts` (~110 lines).
- `src/store/repoLifecycle/session.test.ts` (~1 130 lines, near 1 200 test ceiling): do **not** add new tests there; place all new frontend tests in `src/store/repoTab/openLaunchPaths.test.ts` so `session.test.ts` does not grow.

## Risks / Trade-offs

- [macOS `RunEvent::Opened` path cannot be executed in Linux PR CI] → Keep URL filtering, path normalization, CLI parsing, and `LaunchPathsState` transitions pure and target-independent so unit tests cover all logic on Linux CI, and verify macOS `open -a GitLane /tmp/qa-repo` and `bun run tauri dev -- -- /tmp/qa-repo` explicitly in the manual verification tasks.
- [Adding `take_launch_paths` inside `restoreSession` could break existing Vitest suites that mock `invoke` without a case for it] → Add `"take_launch_paths"` to `LIST_READS` in `src/test/ipcFixtures.ts` and wrap `api.takeLaunchPaths()` in `try/catch` (fallback `[]`) inside `restoreSession` so both existing tests and plain-browser `bun run dev` stay green.
- [Direct CLI invocation while another release instance is running opens a second window until GL-50] → Documented explicitly as a deferred tradeoff; macOS `open -a GitLane <path>` already reuses the running `.app` natively, and `LaunchPathsState` + `OPEN_PATHS_REQUESTED` provide the exact hook GL-50 needs later.
- [macOS `Info.plist` folder association could accidentally make GitLane a default folder opener] → Set `CFBundleTypeRole = Viewer` and `LSHandlerRank = Alternate` in `src-tauri/Info.plist`, and verify in macOS testing that Finder remains the default handler while `open -a GitLane /tmp/qa-repo` works.
- [A warm `open -a` while a user has an unsaved file draft could lose work if routed straight to `loadRepo`] → `openExternalPaths` routes active-tab switches through `guardDirtyFileView`, and `guardedExits.test.ts` mechanically enforces that `useAppBootstrap` never calls raw `loadRepo`.

## Resolved Decisions (from review)

- Non-repository folders opened via CLI / `open -a` reuse `MissingRepoScreen` as-is (including its existing heading copy and **Initialize as git repo** action).
- Multi-path launches (`GitLane /tmp/repo-a /tmp/repo-b`) focus the **first** valid path (`repo-a`).
