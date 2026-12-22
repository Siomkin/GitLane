## ADDED Requirements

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

## MODIFIED Requirements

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
