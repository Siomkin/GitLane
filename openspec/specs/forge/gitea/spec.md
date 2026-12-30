# forge/gitea Specification

## Purpose

GitLane classifies self-hosted Gitea and Forgejo repositories (including custom domains, custom ports, and subpaths), allows per-remote forge and Web URL overrides stored in repository git configuration, and drives Gitea/Forgejo pull requests through REST API v1 using a GitLane-owned OS keychain token.

## Requirements

### Requirement: Per-remote forge type and Web URL overrides take precedence over hostname inference

GitLane SHALL let the user configure an explicit forge type and an optional HTTP(S) Web/API base URL per remote in repository git configuration. When present, those values MUST override hostname-based forge classification and default web root derivation for that remote.

#### Scenario: Custom-domain Gitea remote classified manually
- **WHEN** a repository remote is `https://git.example.com:3000/alice/acme-api.git` and the user sets its forge type to Gitea
- **THEN** GitLane classifies the repository as Gitea instead of an unrecognized host
- **AND** pull-request views, Gitea web links, and Accounts token prompts become available for `git.example.com:3000`

#### Scenario: SSH remote with a custom Web URL override
- **WHEN** a repository remote is `ssh://git@git.example.com:2222/alice/acme-api.git` and the user sets its forge type to Gitea and Web URL to `https://git.example.com:3000`
- **THEN** browser links and Gitea REST API requests target `https://git.example.com:3000` rather than `https://git.example.com`
- **AND** git fetch and push continue using the SSH remote URL unchanged

#### Scenario: Clearing overrides restores hostname inference
- **WHEN** the user resets a remote's forge type back to Auto-detect and clears its Web URL override
- **THEN** GitLane removes the local git configuration keys for that remote and falls back to hostname-based classification

#### Scenario: Invalid Web URL override is rejected before writing
- **WHEN** the user submits a Web URL override with a non-HTTP(S) scheme, embedded credentials, or invalid URL syntax
- **THEN** GitLane rejects the edit with an inline validation error and leaves repository git configuration unchanged

### Requirement: On-demand server probe detects Gitea or Forgejo without background network calls

Opening a repository SHALL remain an offline read with no background network probe. When the user explicitly triggers detection in Repository → Remotes, GitLane SHALL send an unauthenticated bounded HTTP(S) request to the remote's version endpoint and suggest the detected forge without saving credentials or mutating git configuration until the user saves.

#### Scenario: User probes a custom-domain Gitea server
- **WHEN** the user clicks Detect for `https://git.example.com:3000/alice/acme-api.git` and `GET https://git.example.com:3000/api/v1/version` returns a valid Gitea version response
- **THEN** the edit form selects Gitea and shows the detected version string
- **AND** no credentials are sent during the probe

#### Scenario: Probe fails or times out
- **WHEN** the server is unreachable or returns a non-JSON / non-2xx response within the probe timeout
- **THEN** GitLane surfaces a concise failure note in the edit form and lets the user choose the forge type manually

### Requirement: Unrecognized hosts fail explicitly instead of falling back to GitHub CLI

When a repository's remote host is not recognized as a known forge and has no explicit GitHub override or bound GitHub account, pull-request operations MUST fail with an explicit unsupported-forge error rather than invoking `gh`.

#### Scenario: Pull-request load on an unclassified custom host
- **WHEN** a repository only has remote `https://git.example.com:3000/alice/acme-api.git` with no forge override and no bound GitHub account, and a pull-request command runs
- **THEN** GitLane returns an unsupported-forge error naming the host
- **AND** it does not invoke `gh` or prompt for `gh auth login`

### Requirement: Gitea and Forgejo pull requests run over REST API v1 with a keychain token

For a local repository classified as Gitea or Forgejo, GitLane SHALL support listing pull requests, viewing detail with read-only flat discussion comments, viewing commits and changed-file diffs, creating pull requests, bodyless approval, merging (merge, squash, rebase, and optional branch deletion), and closing or reopening pull requests using REST API v1 at `{webRoot}/api/v1`.

#### Scenario: Listing and inspecting a Gitea pull request on a custom port
- **WHEN** the user has saved a valid Gitea keychain token for `git.example.com:3000` and opens the Pull Requests tab
- **THEN** GitLane requests `https://git.example.com:3000/api/v1/repos/alice/acme-api/pulls` using `Authorization: token <token>`
- **AND** selecting a pull request loads its metadata, read-only discussion comments, commits, and diff

#### Scenario: Creating and merging a pull request on a Forgejo server
- **WHEN** a repository is classified as Forgejo with a saved keychain token and the user creates and later squash-merges a pull request with delete-branch enabled
- **THEN** GitLane submits the create and merge requests against the Forgejo REST API v1 endpoints with `Do: "squash"` and `delete_branch_after_merge: true`

#### Scenario: Self-hosted instance on plain HTTP or a reverse-proxy subpath
- **WHEN** a Gitea repository uses `http://git.lan:3000/git/alice/acme-api.git` (or an equivalent Web URL override `http://git.lan:3000/git`)
- **THEN** REST API calls target `http://git.lan:3000/git/api/v1/repos/alice/acme-api/...` without forcing HTTPS or dropping the subpath

### Requirement: Gitea and Forgejo accounts appear in Settings with custom host onboarding

Settings → Accounts SHALL list Gitea and Forgejo as full-support pull-request providers whose Access Token form prompts for the server host (`host` or `host:port`) upfront, prefills it from the active repository's remote or Web URL override, and links to `{webRoot}/user/settings/applications` for token creation and `{webRoot}/user/settings/keys` for SSH keys.

#### Scenario: Connecting Gitea from an open custom-port repository
- **WHEN** the user opens Settings → Accounts → Connect Gitea while a repository on `git.example.com:3000` is active
- **THEN** the host field is visible and prefilled with `git.example.com:3000`
- **AND** the token-creation link opens `https://git.example.com:3000/user/settings/applications`

### Requirement: Rejected Gitea tokens are reported distinctly from missing tokens

When Gitea or Forgejo rejects a saved keychain token with HTTP 401 or 403, GitLane SHALL report that the saved token for that host was rejected or lacks permissions and offer to update it in Settings → Accounts. When no token is stored, GitLane SHALL report that no Gitea or Forgejo token is configured.

#### Scenario: Missing token prompts for Gitea keychain token
- **WHEN** a Gitea repository has no saved token for `git.example.com:3000` and the user opens Pull Requests
- **THEN** GitLane shows a missing-token error naming Gitea and `git.example.com:3000` with an action to open Settings → Accounts

#### Scenario: Expired or revoked token on HTTP 401
- **WHEN** Gitea answers a pull-request call with HTTP 401 for a saved keychain token
- **THEN** GitLane reports that the saved token was rejected and offers to update the token in Settings → Accounts
- **AND** it does not say that no token is configured

### Requirement: Gitea and Forgejo tokens stay strictly in the validated authorization header

A Gitea or Forgejo keychain token MUST travel only in the `Authorization` header to the repository's validated origin, MUST be stripped on cross-origin or scheme-downgrade redirects, and MUST NOT appear in URLs, errors, logs, or IPC payloads.

#### Scenario: Redirect away from validated origin drops authorization
- **WHEN** a Gitea pull-request diff request redirects to a different host, port, or scheme
- **THEN** the redirected request carries no `Authorization` header

#### Scenario: Failed API response never echoes the token
- **WHEN** a Gitea or Forgejo pull-request call fails and the error reaches the frontend
- **THEN** the error text contains neither the token nor the `Authorization` header

### Requirement: Gitea and Forgejo pull requests show their CI checks

For a Gitea or Forgejo pull request, GitLane SHALL show the latest status of every check on its head commit, including Actions jobs. A pending or running status SHALL count as pending, and an error or warning SHALL count as failed. The head commit SHALL be the one the pull request itself ends on, even when its source branch has moved on after a merge. When the server refuses the read, GitLane SHALL report the error instead of showing no checks.

#### Scenario: An Actions run has passed
- **GIVEN** a Gitea pull request whose Actions job succeeded
- **WHEN** the user opens its Checks tab
- **THEN** GitLane lists that job as passed

#### Scenario: The source branch moved on after the merge
- **GIVEN** a merged pull request whose checks passed, and a later failing commit on its source branch
- **WHEN** the user opens its Checks tab
- **THEN** GitLane shows the passed checks of the merged commit

#### Scenario: The commit has no statuses
- **WHEN** no CI has reported on the pull request's head commit
- **THEN** GitLane says there are no checks to show

#### Scenario: The token cannot read statuses
- **WHEN** the server refuses the status request
- **THEN** GitLane shows the provider's error, not an empty list
