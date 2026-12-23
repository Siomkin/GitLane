## ADDED Requirements

### Requirement: Remote URL editors support one-click HTTPS and SSH switching

The remote URL editor and Add remote form SHALL display a protocol selector (HTTPS / SSH) beside the URL field reflecting the current URL's transport. Toggling the protocol SHALL rewrite the URL input immediately while keeping it editable before saving. The selector SHALL be unselected and disabled when the URL is empty, invalid, redacted, or uses a scheme or host format that cannot be safely converted.

#### Scenario: Switching an existing HTTPS remote to SSH and saving
- **GIVEN** `origin` is configured as `https://alice@github.com/org/repo.git` and its inline editor is open
- **WHEN** the user selects SSH in the protocol selector
- **THEN** the URL input updates to `git@github.com:org/repo.git` (dropping `alice@` and preserving `.git`)
- **WHEN** the user saves
- **THEN** git updates `origin` to `git@github.com:org/repo.git`, per-remote HTTPS account binding clears, and the toolbar provider state refreshes

#### Scenario: Switching an SSH remote to HTTPS preserves path and suffix
- **GIVEN** the Add remote form URL is `git@github.com:org/repo` (without `.git`)
- **WHEN** the user selects HTTPS in the protocol selector
- **THEN** the URL input updates to `https://github.com/org/repo` (still without `.git`)

#### Scenario: Failed save keeps editor open and preserves converted input
- **GIVEN** the user switches `origin` from HTTPS to SSH and clicks Save
- **WHEN** the git remote write fails
- **THEN** an error toast is shown, the inline editor remains open, and the converted SSH URL stays in the input

#### Scenario: Empty, invalid, or unsupported URL disables the protocol selector
- **WHEN** the URL input is empty, malformed, uses `git://`, or points to an Azure DevOps remote whose HTTPS and SSH path schemas differ
- **THEN** neither protocol option is selected and the selector is disabled

### Requirement: Protocol conversion handles explicit ports, IPv6, and self-hosted subpaths

Converting HTTP(S) with an explicit port or an IPv6 host to SSH SHALL produce `ssh://git@<host>[:<port>]/<path>` and display a non-blocking hint reminding the user to verify the SSH port when an explicit HTTP port was carried over. Converting SSH to HTTPS SHALL drop any SSH port and, when a self-hosted Web URL override or reverse-proxy subpath root is configured for the remote, use that root without duplicating the subpath; converting back to SSH SHALL strip that configured subpath prefix.

#### Scenario: HTTPS URL with explicit port converts to ssh:// with a port hint
- **GIVEN** the URL input is `https://git.example.com:8443/org/repo.git`
- **WHEN** the user selects SSH in the protocol selector
- **THEN** the URL updates to `ssh://git@git.example.com:8443/org/repo.git`
- **AND** a hint prompts the user to verify the SSH port

#### Scenario: SSH URL with explicit port converts to HTTPS dropping the port
- **GIVEN** the URL input is `ssh://git@git.example.com:2222/org/repo.git` with no Web URL override
- **WHEN** the user selects HTTPS in the protocol selector
- **THEN** the URL updates to `https://git.example.com/org/repo.git`

#### Scenario: Self-hosted Gitea remote with reverse-proxy subpath round-trips cleanly
- **GIVEN** a remote with Web URL override `https://git.example.com:8443/gitea` and SSH URL `ssh://git@git.example.com:2222/org/repo.git`
- **WHEN** the user switches to HTTPS
- **THEN** the URL updates to `https://git.example.com:8443/gitea/org/repo.git`
- **WHEN** the user switches back to SSH
- **THEN** the subpath `/gitea` is stripped so the URL becomes `ssh://git@git.example.com:8443/org/repo.git`

#### Scenario: IPv6 HTTPS remote converts to bracketed ssh:// syntax
- **GIVEN** the URL input is `https://[::1]/org/repo.git`
- **WHEN** the user selects SSH in the protocol selector
- **THEN** the URL updates to `ssh://git@[::1]/org/repo.git`

### Requirement: Redacted remote URLs cannot be converted or persisted

A remote URL containing a redacted credential placeholder (`***` in userinfo, password, or token query parameter) MUST be treated as invalid in the editor, MUST disable protocol switching, MUST block saving in the UI, and MUST be rejected by git write-operand validation so a redacted placeholder is never written back to `.git/config`.

#### Scenario: Token-in-username redacted URL is blocked from conversion and saving
- **GIVEN** a repository remote whose legacy token URL was redacted on read to `https://***@github.com/org/repo.git`
- **WHEN** the user opens its inline editor
- **THEN** the URL is marked invalid, the HTTPS/SSH selector is disabled, and Save is disabled until the user replaces it with a clean URL

#### Scenario: Redacted URL is rejected at the write boundary
- **WHEN** a write operation attempts to set or add a remote URL containing `https://***@github.com/org/repo.git` or `https://github.com/org/repo.git?access_token=***`
- **THEN** the backend refuses the write before invoking git and leaves `.git/config` unchanged

### Requirement: Changing the default remote host refreshes provider and pull-request state

When the user saves a new URL for the repository's default remote that changes its effective host or repository path, GitLane SHALL refresh both the detected forge provider state and pull-request data cleanly so cached pull-request details from the previous remote are not displayed.

#### Scenario: Repointing default remote to a different repository refreshes PRs cleanly
- **GIVEN** the repository's default remote `origin` points to `https://github.com/org/repo-a.git` with pull requests already loaded
- **WHEN** the user edits `origin` to `git@github.com:org/repo-b.git` and saves
- **THEN** the provider indicator updates and pull-request caches reload for `org/repo-b` without retaining stale details from `org/repo-a`
