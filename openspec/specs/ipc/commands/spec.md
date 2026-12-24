## Purpose

Defines the contract every Tauri command honours when it fails: what crosses IPC, where errors are classified and redacted, and how the frontend reports failed reads so no failure is silently rendered as "nothing there".

## Requirements

### Requirement: Command failures cross IPC as a structured error

When any command fails, the rejection value delivered to the frontend MUST be an object with a machine-readable `kind`, a human-readable `message`, and an optional `detail` string. It MUST NOT be a bare string. `kind` values are a closed set that includes at least: `git` (CLI reported failure), `hookRejected`, `auth`, `network`, `staleLease`, `indexLock`, `conflict`, `notARepository`, `missingPath`, `forge`, `internal`.

#### Scenario: git CLI rejection carries a kind and the redacted message
- **WHEN** a write command's `git` subprocess exits non-zero
- **THEN** the rejection has `kind: "git"` (or a more specific kind when classified), `message` holds the redacted stderr summary, and `detail` may hold the full redacted output

#### Scenario: libgit2 read failure is typed
- **WHEN** a read command cannot open or read the repository
- **THEN** the rejection has `kind` `notARepository`, `missingPath`, or `internal` and a `message` free of libgit2 class/code jargon

#### Scenario: hook rejection names the hook
- **WHEN** `git commit` is refused by a `pre-commit` or `commit-msg` hook
- **THEN** the rejection has `kind: "hookRejected"`, `detail` includes the hook name, and `message` is the hook's own reason line rather than task-runner noise

### Requirement: Error classification happens in the backend

The category of a failure MUST be decided where the failure is observed (the process that ran `git`, `gh`, `glab`, `origin`, or libgit2). The frontend MUST NOT need to pattern-match on CLI text to choose a category, copy, or recovery action; it MAY still pattern-match to *format* copy.

#### Scenario: authentication failure on push
- **WHEN** a push is refused because the remote rejected the credential
- **THEN** the rejection arrives as `kind: "auth"` and the frontend offers the sign-in / credential recovery path without inspecting `message`

#### Scenario: stranded index lock
- **WHEN** a staging command fails because `.git/index.lock` exists and no git process holds it
- **THEN** the rejection arrives as `kind: "indexLock"` and the existing index-lock recovery dialog opens based on `kind` alone

#### Scenario: stale optimistic lease
- **WHEN** a leased write finds the expected OID or state no longer matches
- **THEN** the rejection arrives as `kind: "staleLease"` and the frontend refreshes and re-prompts rather than showing a generic error bar

### Requirement: Every error crossing IPC is redacted at one chokepoint

Any error rejection delivered to the frontend MUST have passed through the secret redaction step regardless of which module produced it. Provider tokens, HTTPS passwords, URL-embedded credentials, and one-time device codes MUST be replaced by `***`, whether or not the text contains a URL. This MUST cover recognised bare tokens, `Authorization` header values, and token query parameters, and the same text written to a log.

#### Scenario: token in a git remote error
- **WHEN** `git fetch` fails with a message containing an `https://user:TOKEN@host/…` URL
- **THEN** the delivered `message` and `detail` contain `***` in place of the token

#### Scenario: forge CLI error containing a device code
- **WHEN** a GitHub sign-in child exits with output that includes the one-time device code
- **THEN** the delivered error does not contain the device code

#### Scenario: A bare token in stderr
- **WHEN** a server message reads `remote: invalid token glpat-abc123`
- **THEN** the displayed and logged text does not contain `glpat-abc123`

#### Scenario: An Authorization header in debug output
- **WHEN** tool output includes `Authorization: Bearer abc123`
- **THEN** the displayed and logged text does not contain `abc123`

#### Scenario: A token query parameter
- **WHEN** error text contains a URL with `?private_token=abc123` or `?access_token=abc123`
- **THEN** the displayed and logged text does not contain `abc123`

#### Scenario: An Atlassian API token in a remote URL
- **WHEN** a remote URL has a username beginning `ATATT`
- **THEN** it is treated as a secret rather than an account name

#### Scenario: Ordinary text is unchanged
- **WHEN** error text has no token-shaped content
- **THEN** it is delivered unchanged

### Requirement: Failed background reads are surfaced, not blanked

When a read that populates a UI section (worktrees, stashes, operation status, forge summary, PR stack) fails during a refresh, GitLane MUST show a non-blocking notification naming the section and MUST keep the last successfully loaded data (or an explicit "unavailable" state). It MUST NOT render the section as empty as if the repository had none.

#### Scenario: stash list read fails during refresh
- **WHEN** a repo refresh succeeds for the graph but the stash read rejects
- **THEN** the previously shown stashes remain visible (or the stash section shows "unavailable"), and a notification reports that stashes could not be read

#### Scenario: transient failure clears on next refresh
- **WHEN** the next refresh reads the section successfully
- **THEN** the "unavailable" state and its notification are cleared without user action

### Requirement: Backend events have one declared name and a typed payload

Every event the backend emits to the webview MUST have exactly one declared name shared by the emitter and the listener, and a declared payload type that exists on both sides of IPC. A payload that does not match its declared type MUST be reported as an IPC validation error rather than silently ignored.

#### Scenario: progress event payload mismatch is visible
- **WHEN** the backend emits a progress event whose payload lacks the declared `step` field
- **THEN** the frontend reports an IPC validation error naming the event, and the progress checklist does not advance

#### Scenario: renamed event cannot drift
- **WHEN** an event name is changed on one side only
- **THEN** the parity test fails before the change ships

### Requirement: Every command response is validated at the API seam

Every command response consumed by the frontend MUST be checked against its declared schema before it reaches a store or component. A malformed response MUST surface as a named IPC validation error identifying the command and offending fields.

#### Scenario: backend field renamed without updating the frontend
- **WHEN** a command returns an object missing a required field
- **THEN** the caller receives an error naming the command and the field, and no component dereferences `undefined`

### Requirement: Repository reads keep the interface responsive

A read command whose duration depends on repository size (working tree status, branch listing, diffs, remote and forge inspection) MUST run off the webview main thread so the interface continues to repaint while it runs.

#### Scenario: working-tree status on a large repository
- **WHEN** the user opens a repository with tens of thousands of tracked files and triggers a status read
- **THEN** spinners keep animating and the window responds to input until the status arrives

### Requirement: External tool availability is re-checked without restart

The availability and capability level of `git`, `gh`, `glab`, and `origin` MUST be re-probed after an explicit retry or account/settings change, so installing or upgrading a tool during a session takes effect without relaunching GitLane.

#### Scenario: gh installed after launch
- **WHEN** `gh` was missing at launch, the user installs it, and then retries the PR list
- **THEN** the PR list loads without restarting the app

#### Scenario: git upgraded during a session
- **WHEN** the git version check failed at launch and the user upgrades git and retries a write
- **THEN** the write proceeds without restarting the app

### Requirement: List and blob responses are bounded

Every command that returns a list of paths, commits, or file bytes MUST enforce a documented maximum and MUST indicate truncation when the maximum is hit. Callers that need more MUST page or narrow the request.

#### Scenario: repository file list beyond the bound
- **WHEN** the repository has more tracked and untracked paths than the file-list bound
- **THEN** the response contains at most the bound, flags truncation, and the file panel shows that the list is partial

### Requirement: Exactly three commands may carry a user-entered secret

Only the HTTPS credential approval command, the provider-token save command and the SSH prompt answer command MAY declare a parameter that is a credential (a password, token, passphrase, or secret). The first two MUST hand the secret to their OS-backed store (`git credential approve` or the keychain); the SSH prompt answer MUST go only to the waiting `ssh` process's askpass helper for that one prompt. None of them MUST persist, log, echo, or return it. No other command MAY declare a credential parameter, and no store state, persisted setting, event payload, or log line MAY contain a credential. Free-form user text (terminal keystrokes, commit messages, file contents) is outside this rule.

#### Scenario: provider token saved from settings
- **WHEN** the user pastes a personal access token and saves it
- **THEN** the token reaches the keychain, the response reports only success and non-secret account metadata, and the token appears in no store state, localStorage entry, or log line

#### Scenario: SSH password answered
- **WHEN** the user types a password into the SSH prompt dialog
- **THEN** it reaches only the askpass helper of the `ssh` process that asked, and appears in no store state, event payload, or log line

#### Scenario: a new command tries to accept a secret
- **WHEN** a command other than the three above declares a parameter named or documented as a token, password, or secret
- **THEN** the secret-path audit test fails

### Requirement: Multi-field write commands carry their inputs as one request object

A write command that takes more than six inputs beyond the repository locator MUST accept them as a single request object with named fields rather than as positional arguments. The request object MUST be validated at the API seam so that a missing required field is rejected with a structured error before the command runs, and optional expectations (expected branch, expected head, expected operation state) MUST be expressible as absent fields with the same meaning as "no expectation".

#### Scenario: commit with a pinned identity and an expected head
- **WHEN** the frontend commits with a summary, description, amend flag, pinned author name and email, and an expected branch and head
- **THEN** the command receives every field by name, the commit is created only if the expected head still matches, and the resulting commit carries the pinned identity

#### Scenario: request missing a required field
- **WHEN** a squash request omits the parent commit id
- **THEN** the call is rejected at the API seam with a structured error naming the field, and no git write runs

#### Scenario: expectation left out
- **WHEN** a reset request carries neither an expected head branch nor an expected head id
- **THEN** the reset proceeds without a head-expectation check, exactly as an explicit "no expectation" does today

### Requirement: Closed-set command arguments reject unknown values

A command argument that names one of a fixed set of choices SHALL be rejected at the command boundary when it holds a value outside that set. This covers merge methods, PR state actions, reset modes, and in-progress operation kinds. No provider or write may substitute a default choice for an unknown value.

#### Scenario: Unknown PR state action
- **WHEN** `set_pull_request_state` receives the action `"bogus"`
- **THEN** the command fails with a validation error and the pull request is not closed, reopened, or changed

#### Scenario: Unknown merge method
- **WHEN** a merge is requested with method `"fast"` on any forge
- **THEN** the command fails with a validation error and no merge is performed

### Requirement: libgit2 read failures keep their category

A repository read that fails inside libgit2 SHALL cross IPC with the category derived from the libgit2 error itself, without converting the error to text first. An operating-system error that is not "path not found" MUST NOT be reported as a missing repository.

#### Scenario: Permission denied during a status read
- **WHEN** a working-tree status read fails with a libgit2 OS error caused by a permission problem
- **THEN** the rejection is not `kind: "missingPath"` and the repository tab stays open with an error

#### Scenario: Repository deleted mid-session
- **WHEN** the open repository's folder is deleted and the next read fails
- **THEN** the tab switches to the missing-repository state

### Requirement: Every leased write reports a stale lease as staleLease

Every write guarded by a preview lease SHALL report a changed-since-preview failure as `kind: "staleLease"`. This includes discard-all, hard reset, reset, worktree removal, force-push, branch delete, and hunk or line staging.

#### Scenario: Hard reset after the tree changed
- **WHEN** the user confirms a hard reset after files changed since the preview
- **THEN** the rejection arrives as `kind: "staleLease"`

#### Scenario: Worktree removal after the worktree changed
- **WHEN** the user confirms a worktree removal after the worktree gained new changes
- **THEN** the rejection arrives as `kind: "staleLease"`

### Requirement: Forge authentication failures name the forge and host that failed

A pull-request operation that fails because the forge rejected or lacked credentials SHALL arrive as `kind: "auth"` for every supported forge. Its message MUST name that forge and the repository's host. It MUST NOT tell the user to sign in to a different forge or host.

#### Scenario: Revoked GitHub Enterprise token
- **WHEN** listing pull requests on `ghe.example.test` fails with HTTP 401
- **THEN** the error is `kind: "auth"` and its message names `ghe.example.test`, not `github.com`

#### Scenario: GitLab CLI not signed in
- **WHEN** a GitLab merge-request operation fails because `glab` is not signed in
- **THEN** the error is `kind: "auth"`, names GitLab and its host, and does not mention `gh auth login`

#### Scenario: Bitbucket REST 401
- **WHEN** a Bitbucket pull-request request returns HTTP 401
- **THEN** the error is `kind: "auth"`, so the toast offers "Fix authentication…"

### Requirement: Every command is declared remote-capable or local-only

Every command SHALL belong to exactly one of two closed sets: remote-capable (served for an `ssh://` repository locator) or local-only. The build SHALL fail when a command is in both sets or in neither.

#### Scenario: New command added without a classification

- **WHEN** a developer registers a new command without adding it to either set
- **THEN** the backend test suite fails and names the unclassified command

### Requirement: Local-only commands reject a remote locator with unsupportedOnRemote

When a local-only command receives an `ssh://` repository locator as the repository it acts on, it SHALL reject with `kind: "unsupportedOnRemote"`, naming the command, without contacting the server. This SHALL NOT apply to local-only commands that reach a locator's host themselves, such as connecting to a host, testing a connection, or opening a remote repository's terminal.

#### Scenario: Reveal requested for a remote repository

- **WHEN** the frontend asks to reveal `README.md` of `ssh://devbox/srv/app` in the file manager
- **THEN** the call rejects with `kind: "unsupportedOnRemote"`, and no connection to `devbox` is made for it

#### Scenario: Terminal requested for a remote repository

- **WHEN** the frontend opens a terminal for `ssh://devbox/srv/app`
- **THEN** the call is not rejected with `kind: "unsupportedOnRemote"`, and the terminal's `ssh` runs on this computer and connects to `devbox`

### Requirement: Unreachable servers reject with remoteUnavailable

A remote-capable command that cannot reach its server, because the host is not connected or the connection dropped while the call was in flight, SHALL reject with `kind: "remoteUnavailable"`. The message SHALL name the host.

#### Scenario: Connection drops mid-request

- **WHEN** the connection to `devbox` drops while a status read for one of its repositories is in flight
- **THEN** that read rejects with `kind: "remoteUnavailable"`, and its message names `devbox`

### Requirement: Secret-carrying commands are always local-only

The HTTPS credential approval command, the provider-token save command and the SSH prompt answer command SHALL be local-only. No command SHALL forward a credential parameter to a server.

#### Scenario: Saving a provider token while a remote tab is active

- **WHEN** the user saves a provider token while a remote repository tab is active
- **THEN** the token goes only to the local keychain, and nothing is sent to the server

### Requirement: Server folders can be listed for the open dialog

The backend SHALL list the sub-folders of one directory on a connected host, returning each one's name, whether it is a git repository, and whether it could be read. An unreadable entry SHALL be reported on that entry, not fail the listing. The listing SHALL run on the server and SHALL NOT read file contents.

#### Scenario: Home directory with a repository

- **WHEN** the dialog lists `/home/me` on `devbox`, which contains the repository `app` and the unreadable directory `secret`
- **THEN** the result marks `app` as a repository and `secret` as unreadable, and both are listed

### Requirement: Saved SSH connections are kept by the backend

The backend SHALL list, save and delete saved SSH connections in a GitLane-owned file in the app data directory. Saving SHALL validate every field, SHALL refuse a key-file path that could be read as an `ssh` option, and SHALL refuse a second connection for an origin that already has one. These commands SHALL be local-only and carry no secret: a key file is referred to by its path only.

#### Scenario: Key path that looks like an option

- **WHEN** a connection is saved with the key file `-oProxyCommand=x`
- **THEN** saving is refused and nothing is written

### Requirement: Remote responses meet the same IPC contract as local ones

A remote-capable command's response and errors SHALL have the same shape, schema validation, error categories, size bounds and redaction as the same command on a local repository. A malformed response from the server SHALL be rejected at the API seam like a malformed local response.

#### Scenario: Server error contains a token

- **WHEN** a git command on the server fails with output containing a provider token
- **THEN** the error that reaches the frontend has the token redacted

#### Scenario: Malformed server response

- **WHEN** the server returns a response that does not match the command's declared schema
- **THEN** the call fails as a validation error, and the store keeps its previous data

### Requirement: A damaged saved-connections file is never overwritten

Saving or deleting a saved SSH connection SHALL be refused when the existing saved-connections file cannot be read or parsed. The file MUST be left unchanged, and the error SHALL name it and ask the user to fix or remove it. A file that does not exist SHALL be treated as an empty list.

#### Scenario: Saving over a damaged file

- **WHEN** the saved-connections file contains invalid JSON and the user saves a new connection
- **THEN** saving fails with an error that names the file
- **AND** the file's contents are unchanged

#### Scenario: Deleting with a damaged file

- **WHEN** the saved-connections file cannot be parsed and a delete is requested
- **THEN** the delete fails and the file's contents are unchanged

#### Scenario: First connection

- **WHEN** no saved-connections file exists and the user saves a connection
- **THEN** the file is created with that connection

#### Scenario: Listing with a damaged file

- **WHEN** the saved-connections file cannot be parsed and the connections are listed
- **THEN** the list is empty and the file's contents are unchanged
