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
