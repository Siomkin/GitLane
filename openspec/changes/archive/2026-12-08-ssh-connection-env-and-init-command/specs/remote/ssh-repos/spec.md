# Spec Delta

## ADDED Requirements

### Requirement: Saved connections can configure agent environment variables and a pre-agent init command

When a saved SSH connection defines environment variables or a pre-agent init command, GitLane SHALL run the init command in POSIX `sh` and export the configured variables before starting the agent so remote git and forge commands inherit them. Configured variables SHALL override values set by the init command. Both SHALL apply to agent startup only, never to the integrated remote terminal or agent installation, and SHALL work regardless of the user's remote login shell.

#### Scenario: Environment variables reach remote git and forge operations

- **WHEN** a saved connection defines `https_proxy=http://127.0.0.1:7890` and the user fetches or views pull requests in a repository on that host
- **THEN** the agent starts with `https_proxy` set in its environment, and remote git and forge commands inherit it

#### Scenario: Init command runs before explicit environment variable overrides

- **WHEN** a saved connection defines an init command that exports `https_proxy` and `no_proxy=localhost`, and also defines an explicit environment variable `no_proxy=localhost,.corp`
- **THEN** the init command runs first and the explicit `no_proxy` variable overrides the value from the init command before the agent starts

#### Scenario: Special characters work under non-POSIX login shells

- **WHEN** the connecting user's remote login shell is `fish` or `tcsh` and the saved connection includes single quotes, backslashes, spaces, or `$` in environment values or the init command
- **THEN** the values reach POSIX `sh` and the agent intact without being altered by the login shell

#### Scenario: Agent-only scope leaves remote terminal and agent install untouched

- **WHEN** a saved connection defines environment variables and an init command, and the user either triggers agent installation or opens the integrated remote terminal for a tab on that host
- **THEN** neither agent installation nor the integrated remote terminal applies the saved environment variables or runs the init command

#### Scenario: Unsaved SSH config host is unaffected

- **WHEN** the user opens a repository on a host from `~/.ssh/config` that has no matching saved connection
- **THEN** no custom environment variables or init command are applied when starting the agent

### Requirement: Agent init command output is isolated and failures stop startup

While the pre-agent init command and variable exports run, GitLane SHALL isolate their standard output and standard input from the agent's protocol stream so printed banners or prompts cannot corrupt startup. If the init command exits non-zero, GitLane SHALL abort before starting the agent and report a dedicated init-command failure rather than an SSH authentication or reachability error. A hanging init command SHALL still be bounded by the connect timeout.

#### Scenario: Chatty init command does not corrupt agent startup

- **WHEN** a saved connection's init command writes multi-line status messages to standard output before succeeding
- **THEN** the agent still completes its startup handshake and opens the repository normally

#### Scenario: Non-zero init command exit aborts startup and is not misclassified

- **WHEN** a saved connection's init command prints `Permission denied` and exits with status 1
- **THEN** GitLane does not start the agent, fails the connection with an init-command failure that includes the exit status and detail, and does not report an SSH authentication error

#### Scenario: Hanging init command times out

- **WHEN** a saved connection's init command hangs without exiting
- **THEN** the connection fails once the connect timeout elapses and the remote ssh process is terminated

### Requirement: Connection environment variables and init commands are validated and warned against secrets

GitLane SHALL reject invalid or duplicate environment variable names (requiring case-sensitive POSIX identifiers), NUL or newline characters in values, NUL characters in init commands, and oversized inputs before saving or testing. On Unix, saved connections SHALL be written owner-only. The connection form SHALL warn users not to store passwords, proxy credentials or API tokens in these fields.

#### Scenario: Case-sensitive proxy variables coexist

- **WHEN** the user configures both `http_proxy` and `HTTP_PROXY` on the same saved connection
- **THEN** both entries are accepted and exported to the agent

#### Scenario: Invalid or duplicate environment variable is rejected

- **WHEN** the user enters an invalid variable name such as `1BAD`, enters a duplicate name, or includes a newline in a variable value
- **THEN** GitLane shows a validation error and refuses to save or test the connection

#### Scenario: Non-secret warning is visible in the connection form

- **WHEN** the user opens the add or edit form for an SSH connection
- **THEN** the form displays a warning advising not to place passwords, proxy URL credentials, or API tokens in environment variables or the init command

### Requirement: Editing an active saved connection offers an explicit reconnect

Saving changes to a saved SSH connection SHALL NOT automatically disconnect an active session or drop open remote tabs on that host. When the user edits or saves a connection whose origin currently has an active connected session, GitLane SHALL show an inline notice stating that changes take effect on next connect along with a Reconnect now action that disconnects the host's live session and reconnects open tabs on that host.

#### Scenario: Saving edits keeps the live session open and offers Reconnect now

- **WHEN** a host has an active connected session and the user edits and saves its saved connection's environment variables or init command
- **THEN** the existing session stays connected and GitLane displays an inline notice that changes take effect on next connect with a Reconnect now action

#### Scenario: Choosing Reconnect now applies saved changes to the active host

- **WHEN** the user activates Reconnect now from that notice
- **THEN** GitLane disconnects the host's live session and starts a fresh connection using the updated environment variables and init command, refreshing active remote views on that host

#### Scenario: Editing a connection with no active session shows no reconnect notice

- **WHEN** the user edits and saves a saved connection whose origin has no active connected session
- **THEN** no reconnect notice is shown

## MODIFIED Requirements

### Requirement: SSH connections can be saved and named

The user SHALL be able to save, edit and remove a named SSH connection (host, optional user, port, key file, agent environment variables and init command) from the open dialog and Settings. Each SHALL identify one `ssh://[user@]host[:port]` origin, refusing duplicates. Every connect SHALL use its key ahead of agent keys and show its name in the toolbar and tab tooltip. Saved connection lists SHALL indicate configured environment variables or init commands.

#### Scenario: Key file used for every connect

- **WHEN** the user saves "Work laptop" for `me@build.example` with the key `~/.ssh/work_ed25519`, opens a repository there, and later reconnects after a drop
- **THEN** each connect authenticates with that key, and the toolbar and the tab's tooltip show "Work laptop"

#### Scenario: Duplicate origin

- **WHEN** the user saves a second connection for `me@build.example` on the same port
- **THEN** saving is refused with a message naming the existing connection

#### Scenario: Saved connection lists show environment and init indicators

- **WHEN** a saved connection has two environment variables and an init command configured
- **THEN** both Settings and the open-remote host picker show concise indicators for the environment variable count and init command on that connection's row

#### Scenario: Earlier saved connections remain readable

- **WHEN** GitLane loads a saved connection created before environment variables and init commands existed
- **THEN** the connection loads normally with no environment variables and no init command

### Requirement: A connection can be tested before it is saved

The connection form SHALL offer a test that connects with the form's current values—including unsaved key file, environment variables and init command—installing the agent and asking sign-in questions without saving the connection or opening a repository. The test connection SHALL close afterwards without disturbing any live session on that origin.

#### Scenario: Test then cancel

- **WHEN** the user tests an unsaved connection successfully and then cancels the form
- **THEN** nothing is saved, and no SSH session to that host is left running

#### Scenario: Test validates unsaved environment and init command without disturbing a live session

- **WHEN** a host already has a live session and the user edits the connection form with an unsaved failing init command and clicks Test
- **THEN** the test fails with the init-command error, nothing is saved, and the host's live session remains connected
