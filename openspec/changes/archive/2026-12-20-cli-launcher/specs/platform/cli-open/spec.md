## ADDED Requirements

### Requirement: Release builds forward direct CLI invocations to an already-running instance

When a release desktop build of GitLane is already running, a second release process SHALL forward any resolved path arguments to the running instance, unminimize and focus its main window, and exit without opening a duplicate window. Askpass, `--help`/`-h`, and `--version`/`-V` invocations MUST exit before single-instance forwarding. Debug builds MUST stay isolated from an installed release instance.

#### Scenario: Running `gitlane .` while a release instance is already open

- **GIVEN** a release instance of GitLane is already running with its main window unfocused or minimized
- **WHEN** the user invokes the release binary (or `gitlane` launcher) with `.` from `/home/user/project`
- **THEN** the second process exits without creating a duplicate window
- **AND** the running instance unminimizes, focuses its main window, and opens `/home/user/project` once

#### Scenario: Running `gitlane` with no path arguments while already running

- **GIVEN** a release instance of GitLane is already running in the background
- **WHEN** the user invokes `gitlane` with no path arguments
- **THEN** the second process exits without creating a duplicate window
- **AND** the running instance unminimizes and focuses its main window without changing the active repository

#### Scenario: Printing help or version while a release instance is running

- **GIVEN** a release instance of GitLane is already running
- **WHEN** the user runs `gitlane --version` or `gitlane --help` (either interactively in a terminal/console or with redirected stdout, including in Windows release builds)
- **THEN** the command writes the version or usage text to stdout and exits with status 0 without focusing or disturbing the running instance

#### Scenario: Askpass helper runs while a release instance is open

- **GIVEN** a release instance of GitLane is already running
- **WHEN** Git or SSH spawns the GitLane binary as its askpass helper
- **THEN** the helper answers the prompt and exits before single-instance locking, and no credential enters launch paths, events, or logs

#### Scenario: Local development build does not hijack an installed release app

- **GIVEN** an installed release build of GitLane is running
- **WHEN** a developer launches a debug build with a test repository path
- **THEN** the debug build starts its own isolated window rather than forwarding to the installed release instance

### Requirement: Installable `gitlane` command-line launcher on PATH

GitLane SHALL support checking status, installing, updating, and uninstalling a `gitlane` command-line launcher on macOS, Linux, and Windows without privilege escalation. Every launcher GitLane writes MUST carry an ownership marker; install and uninstall MUST refuse to overwrite or delete any file lacking that marker. Status SHALL report `installed`, `notInstalled`, `needsUpdate`, or `conflict`, along with the target path and whether its directory is on `PATH`.

#### Scenario: Installing the launcher on macOS

- **GIVEN** no `gitlane` file exists at the selected writable target directory (`/usr/local/bin`, `/opt/homebrew/bin`, or `~/.local/bin`)
- **WHEN** the user installs the command-line tool
- **THEN** GitLane writes an executable `gitlane` launcher carrying the GitLane ownership marker that invokes the GitLane executable directly (preserving `--`, leading-dash names, relative paths, nonexistent-path recovery, `--help`/`--version`, and single-instance forwarding)
- **AND** status reports `installed` with the launcher path

#### Scenario: Installing the launcher on Linux

- **GIVEN** no unmanaged `gitlane` file exists in `$XDG_BIN_HOME` (when set) or `~/.local/bin`
- **WHEN** the user installs the command-line tool
- **THEN** GitLane creates the directory if missing and writes an executable `gitlane` launcher carrying the GitLane ownership marker targeting the running AppImage or executable
- **AND** status reports `installed` with the launcher path and whether that directory is currently on `PATH`

#### Scenario: Installing and uninstalling the launcher on Windows

- **GIVEN** no unmanaged `gitlane.cmd` exists in the per-user GitLane bin directory and that directory is not yet in the user's `PATH`
- **WHEN** the user installs the command-line tool
- **THEN** GitLane writes `gitlane.cmd` carrying the GitLane ownership marker targeting the running executable, adds the per-user bin directory to the user's `PATH` without altering unrelated entries, and records that GitLane added that `PATH` entry
- **AND** when the user uninstalls the command-line tool, GitLane removes the owned `gitlane.cmd` and removes only the `PATH` entry GitLane added

#### Scenario: Uninstalling on Windows preserves a pre-existing user PATH entry

- **GIVEN** the per-user GitLane bin directory was already present in the user's `PATH` before installing the launcher
- **WHEN** the user installs and later uninstalls the command-line tool
- **THEN** GitLane removes the owned `gitlane.cmd`
- **AND** leaves the user's pre-existing `PATH` entry intact

#### Scenario: Refusing to overwrite or remove an unmanaged file

- **GIVEN** a user-created or third-party file without the GitLane ownership marker already exists at the target launcher path
- **WHEN** GitLane checks status, attempts to install, or attempts to uninstall
- **THEN** status reports `conflict` with the conflicting path
- **AND** install and uninstall both fail safely without modifying or deleting the unmanaged file

#### Scenario: Detecting and updating a stale launcher after moving the app

- **GIVEN** a GitLane-owned launcher already exists but points to an older or moved GitLane executable or `.app` bundle
- **WHEN** GitLane checks launcher status
- **THEN** status reports `needsUpdate`
- **AND** running install updates the owned launcher in place to point at the current executable and status becomes `installed`

#### Scenario: Debug builds cannot overwrite or uninstall a release launcher

- **GIVEN** a release `gitlane` launcher is already installed on `PATH`
- **WHEN** a developer installs or uninstalls the CLI launcher from a debug build
- **THEN** the debug build operates only on an isolated dev launcher (`gitlane-dev` / dev marker)
- **AND** the installed release `gitlane` launcher and its `PATH` entry remain untouched

#### Scenario: Executable paths with spaces or shell metacharacters are escaped literally

- **GIVEN** the GitLane executable resides in a directory containing spaces or shell metacharacters (such as `$`, backticks, single quotes, `%`, `!`, or `&`)
- **WHEN** GitLane generates the launcher shim or a copyable `PATH` export snippet
- **THEN** the executable path and snippet are literally escaped for the target shell without variable or command expansion

### Requirement: Settings and macOS app menu expose CLI launcher controls

App settings → AI Agents (inside the expanded **Open from CLI & AI agents** card) SHALL display a Command Line Tool section showing live launcher status, target path, Install / Update / Uninstall actions, and a copyable `PATH` export hint when the installed directory is absent from `PATH`. On macOS, the `GitLane` app menu SHALL also offer an Install Command Line Tool item that focuses the main window and opens App settings → AI Agents with **Open from CLI & AI agents** expanded.

#### Scenario: Installing from Settings → AI Agents when target directory is not on PATH

- **GIVEN** the user opens App settings → AI Agents, expands **Open from CLI & AI agents**, and the launcher is not installed
- **WHEN** the user clicks Install and the launcher is written to a directory absent from the user's `PATH`
- **THEN** the section updates to show the `installed` state, the installed path, an Uninstall action, and the shell snippet to add that directory to `PATH`

#### Scenario: Opening Command Line Tool settings from the macOS app menu

- **GIVEN** GitLane is running on macOS with Settings closed (or open on another tab / with **Open from CLI & AI agents** collapsed)
- **WHEN** the user triggers the Install `gitlane` Command Line Tool item in the `GitLane` app menu
- **THEN** GitLane focuses its main window and opens App settings → AI Agents with **Open from CLI & AI agents** expanded so the user can view live status and install, update, copy the `PATH` hint, or uninstall in-app without a native alert popup
