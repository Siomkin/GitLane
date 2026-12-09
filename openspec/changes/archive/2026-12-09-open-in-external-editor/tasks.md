# Tasks

## 1. Rust external editors module (`src-tauri/src/external_editors/`)

- [x] 1.1 Create `src-tauri/src/external_editors/defaults.rs` and `mod.rs` with `ExternalEditor` camelCase serde types, built-in presets (VS Code, Cursor, Zed, Sublime Text, IntelliJ IDEA) with macOS `.app` bundle CLI fallback paths, and atomic JSON load/save/reset in `app_data_dir/external-editors.json` (reusing `terminal_agents::data_dir` and `write_atomically` or a shared helper); verify with unit tests for load, save, reset, and missing-file defaults (`cargo test external_editors`).
- [x] 1.2 Implement `src-tauri/src/external_editors/probe.rs` using `shell_words::split`, `shell::is_env_assignment`, `shell::command_on_path` / `shell::resolve_program`, `shell::executable_exists`, and macOS bundle fallbacks for built-in presets; verify with unit tests covering PATH hits, absolute paths, Windows PATHEXT / macOS bundle fallbacks, and unbalanced quotes (`cargo test external_editors::probe`).
- [x] 1.3 Implement `src-tauri/src/external_editors/template.rs` and `launch.rs` to tokenize templates via `shell_words::split`, substitute `{file}`, `{repo}`, and optional `{line}` per argument (cleanly stripping `:{line}` / standalone line flags when `line` is `None`, and appending `{file}` when omitted), and spawn detached via `Command::new` with `shell::path()` and `shell::hide_console`; verify with unit tests covering shell metacharacters (`a&b|c$(id).txt`), spaces, leading dashes, `{line}` present vs omitted, and missing-binary errors (`cargo test external_editors::template`).
- [x] 1.4 Add `open_path_in_editor(repo, file, editor_spec, line)` in `src-tauri/src/git/write/open_path.rs` using `resolve_existing_leaf(repo, file, PathVerb::Open)` to enforce worktree containment and no-follow symlink guards before delegating to `external_editors::launch`; verify with unit tests rejecting `..`, `.git/config`, missing files, and symlink escapes (`cargo test open_path`).

## 2. Tauri commands, handler registration & remote split

- [x] 2.1 Add `src-tauri/src/commands/external_editors.rs` with async `blocking()` commands `external_editors_get`, `external_editors_set`, `external_editors_reset`, and `external_editor_probe`, and add `open_path_in_editor(path: String, file: String, editor_id: String, line: Option<u32>)` to `src-tauri/src/commands/files.rs`; verify with `(cd src-tauri && cargo check)`.
- [x] 2.2 Register all five commands in `src-tauri/src/lib.rs` (`generate_handler!`) and classify all five as `LOCAL_ONLY` in `src-tauri/src/commands/registration_tests/remote_split.rs`; verify with `(cd src-tauri && cargo test registration_tests)`.

## 3. TypeScript API & Zustand store

- [x] 3.1 Create `src/lib/api/externalEditors.ts` (typed `invoke()` wrappers for `external_editors_get`, `external_editors_set`, `external_editors_reset`, `external_editor_probe`) and add `openPathInEditor(path, file, editorId, line?)` to `src/lib/api/git/files.ts` and `src/lib/api/index.ts`; verify with `bun check`.
- [x] 3.2 Create `src/store/externalEditors.ts` (mirroring `src/store/terminalAgents.ts`, plus `lastUsedEditorId` persisted in `localStorage` and a selector/helper returning enabled+available editors sorted with last-used first) with unit tests in `src/store/externalEditors.test.ts`; verify with `bunx vitest run src/store/externalEditors.test.ts`.
- [x] 3.3 Wire `openPathInEditor(file, editorId, line?)` in `src/store/repoWriteActions/files.ts` and `src/store/repoTypes/writeActions.ts` so successful launches record `lastUsedEditorId` and failures push a notification via `useNotifications` with an "Open Settings" action opening the `editors` Settings tab; verify with unit tests in `src/store/repoWriteActions/files.test.ts` (`bunx vitest run src/store/repoWriteActions/files.test.ts`).

## 4. File context menus & repository Files browser

- [x] 4.1 Add `FileMenuKind.RepoFile` to `src/store/ui/menus.ts`, create `src/components/chrome/overlays/menus/file-context-menu/externalEditorItems.tsx` (respecting `MenuPanel`'s one-level submenu limit, single vs multi-editor layout, last-used ordering, and `useIsRemoteRepo()` disabling), and create `RepoFileMenu.tsx` wired into `FileContextMenu.tsx`; verify with `bun check`.
- [x] 4.2 Integrate external editor items into `WorkingFileMenu.tsx` and `CommittedFileMenu.tsx`, and wire `onContextMenu` on `FileRow` in `src/features/repo-files/rows.tsx` and `src/features/repo-files/FilesPanel.tsx` to open `FileMenuKind.RepoFile`; verify with component tests in `src/components/chrome/overlays/menus/FileContextMenu.test.tsx` and `src/features/repo-files/FilesPanel.test.tsx` (`bunx vitest run src/components/chrome/overlays/menus/FileContextMenu.test.tsx src/features/repo-files/FilesPanel.test.tsx`).

## 5. Settings UI & localization

- [x] 5.1 Add `"editors"` to `SettingsTab` (`src/store/ui/settings.ts`) and register the `External Editors` tab under `application` in `src/components/chrome/SettingsModal.tsx`; build `src/features/external-editors/ExternalEditorsSettings.tsx` (enable/disable, reorder, edit/add/remove custom templates with `{file}` / `{repo}` / `{line}` hint, live availability Check button, Reset to defaults) with tests in `ExternalEditorsSettings.test.tsx`; verify with `bunx vitest run src/features/external-editors/ExternalEditorsSettings.test.tsx`.
- [x] 5.2 Add i18n keys for external editor menus, Settings panel, and error toast actions across `src/locales/*` (`navigation`, `settings`, `errors`) and trigger initial `useExternalEditors.getState().load()` on app startup; verify with `bun run test`.

## 6. Verification & Definition of Done

- [x] 6.1 Run frontend quality gates in `GitLane/`: `bun check`, `bun run lint`, `bun run test`, `bun run build`, `bun run sizes`, and `bun run cycles` — all pass with zero errors.
- [x] 6.2 Run Rust quality gates in `GitLane/src-tauri/`: `cargo check`, `cargo fmt --all -- --check`, `cargo clippy --all-targets --all-features -- -D warnings`, `cargo clippy --all-targets --no-default-features --features agent -- -D warnings`, and `cargo test` — all pass with zero warnings.
- [x] 6.3 Launch the desktop app via `bun run tauri dev` and manually verify: preset auto-detection in Settings, adding a custom template and running Check, opening files from Working changes / Committed files / Files browser (verifying last-used ordering), error toast → "Open Settings" recovery on a broken command, and disabled state on a remote SSH repo. *(Preset detection, custom template + Check, opening files across all 3 menus, metacharacter filename launch, and Reset verified in `bun run tauri dev`; submenu last-used promotion, broken-command error toast recovery, and remote SSH disabled state moved to `docs/manual-verification-backlog.md`.)*
