# cli-open Specification

## Purpose

Defines how the GitLane desktop application accepts repository paths at process launch and from operating-system open requests on macOS, while keeping askpass helpers and platform flags isolated from repository path intake.

## Requirements

### Requirement: Positional CLI path arguments resolve against the caller's working directory

When launched with one or more positional path arguments, the desktop application SHALL resolve each relative path against the caller's working directory, lexically normalize path segments, and pass the resulting paths to the UI in order with duplicates removed. An existing regular file path SHALL resolve to its parent directory so repository discovery targets the enclosing folder.

#### Scenario: Opening the current directory with a relative dot argument

- **GIVEN** the caller's working directory is `/home/user/project`
- **WHEN** the desktop application is launched with `.`
- **THEN** `/home/user/project` is delivered to the UI as a launch path

#### Scenario: Opening a subdirectory or linked worktree via relative path

- **GIVEN** the caller's working directory is `/home/user/project/packages/ui`
- **WHEN** the desktop application is launched with `../api`
- **THEN** `/home/user/project/packages/api` is delivered to the UI as a launch path

#### Scenario: Passing a file inside a repository

- **GIVEN** `/home/user/project/README.md` is an existing regular file
- **WHEN** the desktop application is launched with `/home/user/project/README.md`
- **THEN** `/home/user/project` is delivered to the UI as the launch path

#### Scenario: Duplicate arguments collapse in order

- **GIVEN** the caller's working directory is `/home/user/project`
- **WHEN** the desktop application is launched with `. /home/user/other /home/user/project`
- **THEN** the launch paths delivered to the UI are `/home/user/project` followed by `/home/user/other`

#### Scenario: Nonexistent path is preserved for user-visible recovery

- **WHEN** the desktop application is launched with `/tmp/does-not-exist`
- **THEN** `/tmp/does-not-exist` is delivered to the UI rather than silently dropped

### Requirement: Askpass helper invocations bypass CLI parsing

When the desktop binary is invoked as a Git or SSH askpass helper, it MUST answer the credential or SSH prompt and exit before any CLI argument parsing, help or version output, or application startup occurs. No credential value SHALL enter launch state, events, or logs.

#### Scenario: Git askpass prompt argument is not parsed as a path or flag

- **GIVEN** the binary is spawned with the Git askpass marker environment variable and argument `Password for 'https://example.com': `
- **WHEN** the process starts
- **THEN** it answers through the credential broker and exits without initializing the UI or recording any launch path

#### Scenario: SSH askpass invocation bypasses CLI parsing

- **GIVEN** the binary is spawned with the SSH askpass marker environment variable and a host-key or passphrase prompt argument
- **WHEN** the process starts
- **THEN** it forwards the prompt to the running app's askpass listener and exits without initializing the UI or recording any launch path

### Requirement: CLI flags and options do not masquerade as repository paths

The desktop binary SHALL exit after printing its version on `--version` or `-V` and brief usage on `--help` or `-h` without opening a window. Before a `--` terminator, unrecognized leading-dash flags and macOS LaunchServices flag-value pairs SHALL be ignored rather than treated as repository paths. After `--`, every argument SHALL be treated as a literal path, including names starting with `-`.

#### Scenario: Printing version exits cleanly without launching a window

- **WHEN** the desktop binary is invoked with `--version`
- **THEN** it writes the product name and package version to stdout and exits with status 0 without starting the GUI

#### Scenario: Printing help exits cleanly without launching a window

- **WHEN** the desktop binary is invoked with `--help`
- **THEN** it writes brief usage information to stdout and exits with status 0 without starting the GUI

#### Scenario: macOS LaunchServices flags are ignored

- **WHEN** the desktop binary is invoked with `-psn_0_12345 -NSDocumentRevisionsDebugMode YES`
- **THEN** no launch paths are recorded, neither `-psn_0_12345` nor `YES` is treated as a repository path, and the app launches normally

#### Scenario: Unknown runner or toolkit flags do not block launch

- **WHEN** the desktop binary is invoked with `--remote-debugging-port=9222 /tmp/qa-repo`
- **THEN** `--remote-debugging-port=9222` is ignored and `/tmp/qa-repo` is delivered as the launch path

#### Scenario: Leading-dash directory name after terminator

- **GIVEN** the caller's working directory is `/tmp/workspace`
- **WHEN** the desktop binary is invoked with `-- -dash-repo`
- **THEN** `/tmp/workspace/-dash-repo` is delivered as the launch path

### Requirement: macOS file-open events deliver local folder paths without duplicate opens

On macOS, the desktop application SHALL accept local folder open requests delivered by the operating system (such as `open -a GitLane /home/user/repo` or Dock icon drops) on both cold start and while already running, focusing the main window on warm open. Only `file://` URLs SHALL be accepted; non-file URL schemes MUST be ignored. Each delivered path SHALL be handed to the UI exactly once.

#### Scenario: Cold start via macOS open command

- **GIVEN** GitLane is not running
- **WHEN** the user launches GitLane via `open -a GitLane /home/user/repo`
- **THEN** the `file:///home/user/repo` open event is buffered until the UI is ready and delivered once on startup

#### Scenario: Warm open while GitLane is already running

- **GIVEN** GitLane is already running with its main window unfocused or minimized
- **WHEN** the user runs `open -a GitLane /home/user/other-repo`
- **THEN** the main window is unminimized and focused, and `/home/user/other-repo` is delivered once to the UI without relaunching

#### Scenario: Non-file URL scheme is ignored

- **WHEN** macOS delivers an open event containing `gitlane://open?path=/tmp/repo` or `https://example.com`
- **THEN** the URL is ignored and no launch path is queued or emitted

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

#### Scenario: Ignoring an AppImage variable inherited from another application

- **GIVEN** GitLane is installed from a package and was started from an application that is itself an AppImage, so `APPIMAGE` names that application
- **WHEN** GitLane checks status or installs the launcher
- **THEN** the launcher target is GitLane's own executable

#### Scenario: Running the launcher from Git Bash on Windows

- **GIVEN** the launcher is installed on Windows
- **WHEN** the user runs `gitlane .` in Git Bash
- **THEN** an extensionless `gitlane` script installed beside `gitlane.cmd`, carrying the GitLane ownership marker, launches GitLane
- **AND** uninstall removes both files, or reports an error and leaves the launcher installed

#### Scenario: A user's own `gitlane` script in the Windows launcher directory

- **GIVEN** a `gitlane` file without the GitLane ownership marker exists beside `gitlane.cmd`
- **WHEN** the user installs, updates or uninstalls the launcher
- **THEN** GitLane manages `gitlane.cmd` and its `PATH` entry as usual and leaves that file unchanged

#### Scenario: Windows user name with non-ASCII characters

- **GIVEN** GitLane is installed under a `%LOCALAPPDATA%` path containing non-ASCII characters
- **WHEN** the user installs the launcher
- **THEN** `gitlane.cmd` reaches the executable through `%LOCALAPPDATA%` instead of the literal path
- **AND** an executable at any other non-ASCII path is read as UTF-8 and the console's code page is restored before GitLane starts

#### Scenario: Launcher written by an earlier version

- **GIVEN** an owned launcher that starts the running GitLane but whose files differ from what the running version would write
- **WHEN** GitLane checks launcher status
- **THEN** status reports `needsUpdate`
- **AND** Settings keeps offering the `gitlane` command while that launcher still works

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

### Requirement: Launch paths apply to one launch only

A relaunch after installing an update SHALL restore the last session and MUST NOT replay the path arguments GitLane was originally started with.

#### Scenario: Restarting to finish an update after `gitlane .`

- **GIVEN** GitLane was started with `gitlane .`
- **WHEN** the user restarts it to finish an update
- **THEN** the new process receives no launch path and reopens the last active repository

### Requirement: The window outlives the command that opened it

On macOS and Linux, a release build started by the `gitlane` launcher SHALL be outside its caller's process group by the time the launcher returns, so stopping that group does not close GitLane.

#### Scenario: An agent tool stops its process group

- **GIVEN** an agent tool started GitLane with `gitlane .`
- **WHEN** the tool terminates its own process group as soon as the command returns
- **THEN** GitLane keeps running

### Requirement: An outdated launcher is refreshed at startup

At startup, GitLane SHALL rewrite an installed launcher it owns when that launcher already starts the running copy of GitLane and only its contents are outdated, without asking the user or delaying the window. It MUST NOT install a launcher the user has not installed, repoint one that starts another copy of GitLane, change a file without the ownership marker, or add back a Windows `PATH` entry the user removed. When the rewrite fails, Settings SHALL keep offering Update.

#### Scenario: Starting after an app update that changed the launcher
- **GIVEN** an owned launcher written by an earlier version that starts this copy of GitLane
- **WHEN** the updated GitLane starts
- **THEN** the launcher is rewritten and Settings reports `installed`

#### Scenario: The launcher starts another copy of GitLane
- **GIVEN** an owned launcher that starts a different GitLane executable
- **WHEN** GitLane starts
- **THEN** the launcher is unchanged and Settings reports `needsUpdate`

#### Scenario: The launcher is not installed
- **GIVEN** no `gitlane` launcher is installed
- **WHEN** GitLane starts
- **THEN** no launcher is written

#### Scenario: The user removed the Windows PATH entry
- **GIVEN** an outdated launcher on Windows whose directory the user removed from their user `PATH`
- **WHEN** GitLane starts
- **THEN** the user `PATH` is unchanged and Settings still offers Update

#### Scenario: The launcher cannot be written
- **GIVEN** an outdated launcher in a directory the user cannot write to
- **WHEN** GitLane starts
- **THEN** GitLane opens normally and Settings still offers Update
