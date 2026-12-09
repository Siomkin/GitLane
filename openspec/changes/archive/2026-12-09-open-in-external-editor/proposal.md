# Proposal

- **Jira key:** None (tracks GitHub issue `#705`).
- **Processes touched:** Rust backend, Tauri IPC, React/TypeScript frontend.
- **Reference modules to follow:**
  - Persistent configurable CLI list + PATH probing + Settings CRUD: `src-tauri/src/terminal_agents/` (`agents.rs`, `defaults.rs`, `probe.rs`), `src/store/terminalAgents.ts`, `src/features/terminal/TerminalAgentsSettings.tsx`.
  - Worktree file-open guards and OS spawning: `src-tauri/src/git/write/open_path.rs`, `src-tauri/src/git/write/path_guards.rs`, `src-tauri/src/shell.rs`.
  - File context menus: `src/components/chrome/overlays/menus/FileContextMenu.tsx` and `file-context-menu/{WorkingFileMenu,CommittedFileMenu,DirectoryFileMenu}.tsx`.

## Why

Developers reviewing diffs or browsing repository files in GitLane often need to jump straight into their preferred IDE (VS Code, Cursor, Zed, etc.) for LSP, formatting, and debugging. Today, committed file menus have no external-open action at all, the repository Files browser has no file context menu, and working-tree rows only offer "Default Application" (which on macOS/Windows frequently opens a previewer or wrong app for source files) and "Reveal in Finder", forcing users to bounce through the file manager.

## What Changes

- **External editor registry & auto-detection (Rust):** Add a persisted per-app `external-editors.json` config (mirroring `terminal-agents.json`) seeded with built-in presets (VS Code, Cursor, Zed, Sublime Text, IntelliJ IDEA, Neovim/custom) whose availability is probed fresh via `shell::path()` (login-shell PATH + Windows `PATHEXT`) with macOS `.app` bundle CLI fallbacks (e.g. `/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code`).
- **Custom command templates with placeholders:** Support user-defined and editable command templates using `{file}` (absolute worktree file path), `{repo}` (repository worktree root), and optional `{line}` (1-based line number, cleanly stripped when omitted).
- **Safe process spawning (`open_path_in_editor`):** Reuse `resolve_existing_leaf` (worktree containment + no-follow symlink guard) and spawn the tokenized command directly via `std::process::Command` without routing through a shell (`sh -c` / `cmd.exe`), preventing shell injection from repository-controlled filenames.
- **File context menus across all three file surfaces:**
  - Add external editor actions to `WorkingFileMenu`, `CommittedFileMenu`, and a new context menu for file rows in `FilesPanel` (repository file browser).
  - Show only detected/available editors; when multiple editors are available, present a submenu and remember the last-used editor as the first / quick action.
  - Disable external-editor actions on remote SSH repositories with the existing `remoteUnavailableLabel()` reason (all new commands are `LOCAL_ONLY`).
- **Settings UI & error recovery:** Add an External Editors configuration panel in Settings (presets, enable/disable, custom command templates, executable probe/check, and reset to defaults) and surface a notification toast with an "Open Settings" action when launching an editor fails or the CLI is missing.

## Capabilities

### New Capabilities
- `repo-files/external-editors`: Built-in external editor presets, fresh CLI availability detection (login-shell PATH + macOS bundle fallback), custom command templates (`{file}`, `{repo}`, `{line}`), context-menu launch from working, committed, and repository file lists with last-used priority, Settings management, remote-repo disabling, and launch-failure recovery toasts.

### Modified Capabilities
- `platform/security`: Extend worktree path-opening invariants to external editor launches — enforce worktree leaf/symlink guards and direct argv execution (never shell interpolation) for repository-controlled paths.

## Non-goals

- Jumping to a specific line number from diff hunks, blame rows, or PR inline comments (the backend command and template engine accept an optional `line` parameter now so templates like `code --goto {file}:{line}` work out of the box, but diff/comment UI triggers are deferred to a follow-up).
- Wiring `git difftool` / `mergetool` configuration into Settings or `WorkingFileMenu`.
- Opening files in an external editor on a remote SSH host (e.g. VS Code Remote-SSH URI handoff).
- Adding any new Tauri plugin, capability, or CSP entry (reuses existing `std::process::Command`, `shell.rs`, and `app_data_dir`).

## Security, Auth & IPC Risk

- **Secrets & auth:** None. No credentials, provider tokens, or user secrets are accepted, stored, logged, or passed over IPC.
- **Command injection & path escape:** Repository-controlled file paths and repo paths can contain spaces, leading dashes, quotes, or shell metacharacters (`&`, `|`, `;`, `$`, backticks). The backend MUST validate the target via `resolve_existing_leaf` (rejecting `..`, `.git`, missing files, and ancestor/leaf symlink escapes) and MUST tokenize the user's command template via `shell_words::split` before substituting `{file}` / `{repo}` / `{line}` per argument into `Command::new(...)` — never concatenating into a shell string.
- **Remote split:** Every new IPC command (`external_editors_get`, `external_editors_set`, `external_editors_reset`, `external_editor_probe`, `open_path_in_editor`) acts on the local machine and MUST be classified `LOCAL_ONLY` in `src-tauri/src/commands/registration_tests/remote_split.rs`.

## Impact

- **Backend (`src-tauri/`):** New `external_editors` module, new `open_path_in_editor` in `git/write/open_path.rs` (or `external_editors::launch`), new commands in `commands/files.rs` (or `commands/external_editors.rs`) registered in `lib.rs` and `registration_tests/remote_split.rs`.
- **Frontend (`src/`):** New `src/lib/api/externalEditors.ts` + `openPathInEditor` in `src/lib/api/git/files.ts`, new `src/store/externalEditors.ts`, updates to `WorkingFileMenu.tsx`, `CommittedFileMenu.tsx`, `FilesPanel.tsx` / `rows.tsx`, `FileContextMenu.tsx`, `store/ui/menus.ts`, `SettingsModal.tsx`, and i18n locale files.
- **Dependencies:** None (reuses `shell_words`, `serde`, `tauri::Manager`, existing UI primitives).
