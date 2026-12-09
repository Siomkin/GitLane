# Design

## Context

See `proposal.md` for motivation and scope. GitLane already has:
- Login-shell `PATH` resolution, Windows `PATHEXT` resolution, and console hiding in `src-tauri/src/shell.rs`.
- Atomic JSON config persistence + fresh `PATH` probing in `src-tauri/src/terminal_agents/` (`data_dir`, `write_atomically`, `shell_words::split`).
- Worktree path/symlink containment guards in `src-tauri/src/git/write/path_guards.rs` (`resolve_existing_leaf`).
- One-level accordion context menus (`MenuPanel` in `src/components/chrome/overlays/shared.tsx`) and `FileContextMenu` dispatching on `FileMenuKind` (`Working`, `Committed`, `Directory`).

## Goals / Non-Goals

**Goals:**
- Provide zero-config auto-detection for common external editors across macOS, Windows, and Linux, plus full customization in Settings.
- Reuse existing security guards (`resolve_existing_leaf`) and eliminate shell-injection risk when expanding custom command templates.
- Keep `WorkingFileMenu`, `CommittedFileMenu`, and the new `FilesPanel` file context menu consistent within `MenuPanel`'s one-level submenu constraint.
- Introduce zero new Tauri plugins, capabilities, CSP entries, or npm/Cargo dependencies (verified against `docs/tauri-plugin-decisions.md`).

**Non-Goals:**
- Line-number jump UI triggers from diff hunks or PR inline comments (the IPC and template engine accept `line: Option<u32>` now; UI callers pass `None` in this change).
- `git difftool` / `mergetool` configuration or remote SSH editor handoff.

## Engine & IPC Contract

- **Engine:** Local OS process spawn via `std::process::Command` (no `git` CLI write, no forge provider). Worktree path resolution uses `resolve_existing_leaf` (which opens/drops `git2::Repository` inside `blocking()` to read `workdir()` and runs no-follow symlink checks).
- **Four-layer IPC lockstep:**
  1. **Impl:**
     - `src-tauri/src/external_editors/` (`mod.rs`, `defaults.rs`, `probe.rs`, `template.rs`, `launch.rs`, `tests/`) — config persistence (`external-editors.json` in `app_data_dir`), preset catalog + macOS bundle fallback probing, safe argv template expansion, and detached process spawning.
     - `src-tauri/src/git/write/open_path.rs` — `open_path_in_editor(repo, file, command_template, fallback_paths, line)` calling `resolve_existing_leaf(repo, file, PathVerb::Open)` and delegating spawn to `external_editors::launch`. (Alternatively `external_editors::launch` takes the resolved `workdir` + `absolute_file` from `open_path.rs` so `path_guards` stays `pub(super)` inside `git::write`.)
  2. **Commands + handler:**
     - `src-tauri/src/commands/external_editors.rs` (new, mirroring `commands/terminal.rs` agent commands): `external_editors_get`, `external_editors_set`, `external_editors_reset`, `external_editor_probe`.
     - `src-tauri/src/commands/files.rs`: `open_path_in_editor(path: String, file: String, editor_id: String, line: Option<u32>)`.
     - Register all 5 commands in `src-tauri/src/lib.rs` (`generate_handler!`) and classify all 5 as `LOCAL_ONLY` in `src-tauri/src/commands/registration_tests/remote_split.rs`.
     - Every command is `async fn` wrapping filesystem/PATH/git2 work in `blocking(move || …)`.
  3. **Types:** camelCase serde structs in `src-tauri/src/external_editors/mod.rs` (`ExternalEditor`: `id`, `name`, `command`, `enabled`, `builtin`, `available`, `resolvedPath?`).
  4. **TS API:**
     - `src/lib/api/externalEditors.ts` (flat, matching `terminal.ts` / `updater.ts`) for `get`, `set`, `reset`, `probe`.
     - `src/lib/api/git/files.ts`: add `openPathInEditor(path, file, editorId, line?)`.

## Decisions

### 1. Preset detection & macOS `.app` bundle fallback
- **Decision:** Seed `external-editors.json` with built-in presets:
  - **VS Code:** `code --goto {file}:{line}` (macOS fallback: `/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code`, `~/Applications/...`)
  - **Cursor:** `cursor --goto {file}:{line}` (macOS fallback: `/Applications/Cursor.app/Contents/Resources/app/bin/cursor`)
  - **Zed:** `zed {file}:{line}` (macOS fallback: `/Applications/Zed.app/Contents/MacOS/cli`)
  - **Sublime Text:** `subl {file}:{line}` (macOS fallback: `/Applications/Sublime Text.app/Contents/SharedSupport/bin/subl`)
  - **IntelliJ IDEA:** `idea --line {line} {file}` (macOS fallback: `/Applications/IntelliJ IDEA.app/Contents/MacOS/idea`)
- **Probing order:** First resolve the command's executable token via `shell::path()` (`command_on_path` / `resolve_program` on Windows, or direct `executable_exists` for absolute paths). If a built-in preset's bare command is not on `PATH` on macOS, check its known `.app` bundle CLI paths via `shell::executable_exists` and use that resolved path at launch time.
- **Alternative considered:** Relying solely on `PATH`. Rejected because macOS users frequently install VS Code/Cursor/Zed by dragging `.app` to `/Applications` without running *"Install CLI in PATH"*.

### 2. Safe template tokenization & `{line}` omission
- **Decision:** Parse the command template with `shell_words::split` **before** placeholder substitution. Extract leading `VAR=value` assignments via `shell::is_env_assignment`, then the program token, then each argument token. For each argument:
  - When `line` is `Some(n)`: replace `{file}` with `absolute_file`, `{repo}` with `workdir`, `{line}` with `n.to_string()`.
  - When `line` is `None`:
    - If a token contains `{file}` and `{line}` together (e.g. `{file}:{line}`), strip `:{line}` (or `+{line}`) cleanly so it becomes `{file}` alone.
    - If a token is purely `{line}` (e.g. `--line {line}` or `+{line}`), drop that token and its immediately preceding line-flag token (`--line`, `-l`, `--goto` only when standalone line flag; note `code --goto /abs/file` still works, or drop `--line` paired with `{line}`).
  - If the template contains no `{file}` placeholder at all, append `absolute_file` as the final argument so simple commands like `code` or `/usr/local/bin/zed` work out of the box.
  - Spawn directly with `Command::new(resolved_program).args(&args).current_dir(workdir).env("PATH", shell::path())` + `shell::hide_console(&mut cmd)` + `cmd.spawn()`.
- **Alternative considered:** Running through `sh -c` / `cmd /C`. Rejected due to command-injection risk from repository filenames containing shell metacharacters.

### 3. Passing `editor_id` over IPC (not raw command strings)
- **Decision:** `open_path_in_editor(path, file, editor_id, line)` accepts the configured `editor_id` and looks up the saved command template from `external-editors.json` in Rust.
- **Rationale:** Keeps the command execution surface scoped to user-saved Settings config rather than accepting arbitrary command strings over IPC, and lets Rust resolve macOS bundle fallbacks consistently.

### 4. Context menu layout within `MenuPanel`'s one-level submenu limit
- **Decision:**
  - Introduce a shared helper `src/components/chrome/overlays/menus/file-context-menu/externalEditorItems.tsx` used by `WorkingFileMenu`, `CommittedFileMenu`, and a new `RepoFileMenu` (new `FileMenuKind.RepoFile` variant in `src/store/ui/menus.ts`, wired to `onContextMenu` on `FileRow` in `src/features/repo-files/FilesPanel.tsx`).
  - Filter to `editors.filter(e => e.enabled && e.available)`, sorted so `lastUsedEditorId` (if present and available) is first.
  - **1 available editor:** Render a single direct row `Open in <Name>` (no submenu).
  - **2+ available editors:** Render `Open in <LastUsedName>` as a direct quick action, plus an `Open in Editor ▸` one-level accordion listing all available editors (or inside `WorkingFileMenu`'s existing `Open ▸` group: place `Open in <LastUsedName>` as a top-level item above `Open ▸`, and list remaining editors + Default Application + Reveal inside `Open ▸` — keeping every menu strictly ≤ 1 submenu level).
  - **0 available editors:** Omit editor rows (Default Application and Reveal remain available).
  - On remote SSH repos (`useIsRemoteRepo()`), render editor actions disabled with `remoteUnavailableLabel()`.
- **Store & persistence:**
  - Add `src/store/externalEditors.ts` (mirroring `src/store/terminalAgents.ts`): holds `editors`, `loaded`, `lastUsedEditorId` (persisted in `localStorage` under `gitlane:lastExternalEditorId` so opening a file never rewrites `external-editors.json`), and actions `load`, `save`, `reset`, `probe`, `recordLastUsed`.
  - Add `openPathInEditor(file, editorId, line?)` action in `src/store/repoWriteActions/files.ts`. On error, push a notification via `useNotifications` with an `"Open Settings"` action calling `useUi.getState().openSettings("editors")`.

### 5. Settings UI placement & size-ceiling plan
- **Decision:** Add an `"editors"` tab (`External Editors`) under the `application` group in `SettingsModal.tsx` (`SettingsTab` union in `src/store/ui/settings.ts`), implemented as a folder module `src/features/external-editors/` (`ExternalEditorsSettings.tsx` + row/editor subcomponents, mirroring `TerminalAgentsSettings.tsx`).
- **Size-ceiling plan:**
  - `WorkingFileMenu.tsx` is currently 267 lines; extracting shared external-editor menu building into `file-context-menu/externalEditorItems.tsx` keeps `WorkingFileMenu.tsx` under 290 lines and avoids duplicating logic across `WorkingFileMenu`, `CommittedFileMenu`, and `RepoFileMenu`.
  - Keep every new Rust file under 250 lines by splitting `external_editors/` into `mod.rs`, `defaults.rs`, `probe.rs`, `template.rs`, `launch.rs`.

## Risks / Trade-offs

- **Committed file missing from worktree** → A file shown in an older commit may have been deleted or renamed in HEAD/worktree. `resolve_existing_leaf` rejects missing paths cleanly; the error toast explains the file is not in the current worktree rather than crashing or opening a blank buffer.
- **Custom CLI wrapper exits non-zero immediately after spawn** → `cmd.spawn()` catches missing binaries (`ENOENT`) and permission errors immediately without blocking the Tauri blocking pool if an editor stays attached to stdout/stderr. Trade-off: an editor that starts successfully and later exits with a runtime error won't surface a toast; acceptable and standard for GUI app launchers.
- **macOS login-shell PATH cached once per session** → Inherited from `shell::path()`. Users who install a CLI mid-session can still use the macOS bundle fallback or enter an explicit path in Settings and click Check.
