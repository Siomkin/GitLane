# Spec Delta

## Purpose

Lets users open worktree files in detected or custom-configured external editors directly from file context menus across working changes, committed file lists, and the repository file browser, with Settings management and clear launch-error recovery.

## ADDED Requirements

### Requirement: Built-in external editor presets are auto-detected on the local machine

GitLane SHALL include built-in presets for common external editors (including VS Code, Cursor, Zed, and Sublime Text) and SHALL probe each preset's executable fresh against the user's login-shell `PATH` and platform standard install locations (such as macOS application bundle CLI paths). Availability MUST NOT be persisted to disk. Only enabled editors whose executable is detected SHALL appear as active choices in file context menus.

#### Scenario: VS Code is installed and detected via PATH or macOS app bundle
- **WHEN** the user has VS Code installed on the local machine and opens a file context menu
- **THEN** VS Code is offered as an available external editor option

#### Scenario: Uninstalled preset is hidden from context menus
- **WHEN** a built-in editor preset's executable is not found on the local machine
- **THEN** that preset does not appear in file context menus

### Requirement: Users can configure custom external editor command templates in Settings

GitLane SHALL provide an External Editors section in Settings where users can enable, disable, reorder, edit, add, remove, probe, or reset editor entries to defaults. Each editor entry MUST accept a command template supporting `{file}` (absolute worktree file path), `{repo}` (repository worktree root path), and optional `{line}` (1-based line number). When no line number is supplied, `{line}` and any attached line-number syntax MUST be omitted cleanly so the command still targets the file.

#### Scenario: Custom editor template with file and repo placeholders
- **WHEN** a user configures a custom editor with template `my-ide {repo} {file}` and invokes it on a file
- **THEN** GitLane launches `my-ide` with the repository worktree root and the file's absolute path as arguments

#### Scenario: Template with optional line placeholder launched without a line number
- **WHEN** an editor template contains `code --goto {file}:{line}` and is invoked from a file context menu without a line number
- **THEN** GitLane invokes `code` targeting the file path without a dangling `:`, empty line suffix, or syntax error

#### Scenario: Template with optional line placeholder launched with a line number
- **WHEN** an editor template contains `code --goto {file}:{line}` and is invoked with line `42`
- **THEN** GitLane passes the file path paired with line `42` to the editor

#### Scenario: Probing an editor command in Settings
- **WHEN** a user edits an editor command in Settings and runs the availability check
- **THEN** GitLane reports whether the executable can be resolved on the local machine without launching the editor

### Requirement: File context menus expose external editors with last-used priority

Working-tree file menus, committed file menus, and repository file browser context menus SHALL offer opening the file in an available external editor. When one external editor is available, the menu SHALL offer it directly. When multiple external editors are available, the menu SHALL allow choosing among them and SHALL place the most recently used editor first.

#### Scenario: Single available editor in a committed file menu
- **WHEN** only Zed is detected and the user right-clicks a file in a commit's changed-file list
- **THEN** the context menu offers opening that file in Zed

#### Scenario: Multiple available editors remember the last-used choice
- **WHEN** both VS Code and Zed are detected and the user opens a file in Zed
- **THEN** subsequent file context menus place Zed as the first external editor option

#### Scenario: Context menu in the repository file browser
- **WHEN** the user right-clicks a file row in the repository Files panel
- **THEN** a context menu opens offering in-app open, available external editors, reveal in file manager, and path copy actions

### Requirement: External editor actions are disabled on remote SSH repositories

Opening a file in a local external editor is a local-machine operation and MUST be disabled when the active repository is a remote SSH repository, explaining that the action is unavailable for remote repositories.

#### Scenario: Right-clicking a file in a remote SSH repository
- **WHEN** the active repository is connected over SSH and the user opens a file context menu
- **THEN** external editor actions are disabled with the remote-unavailable explanation

### Requirement: Failed editor launches surface a toast with a Settings shortcut

When launching an external editor fails (for example, the configured CLI is missing, the command template is invalid, or the target file no longer exists in the worktree), GitLane MUST display an error notification explaining the failure and offering a direct action to open External Editors in Settings.

#### Scenario: Configured editor executable is missing at launch time
- **WHEN** a user triggers an external editor whose executable cannot be found or fails to spawn
- **THEN** GitLane shows an error toast describing the failure and includes an action that opens Settings to External Editors
