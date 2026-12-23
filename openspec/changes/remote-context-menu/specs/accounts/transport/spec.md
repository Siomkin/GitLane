## ADDED Requirements

### Requirement: Remote URL editors support one-click HTTPS and SSH switching

The remote URL editor and Add remote form SHALL display a protocol selector (HTTPS / SSH) beside the URL field reflecting the current URL's transport. Toggling the protocol SHALL rewrite the URL input immediately while keeping it editable before saving. The selector SHALL be unselected and disabled when the URL is empty, invalid, redacted, or cannot be safely converted.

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
- **WHEN** the URL input is empty, malformed, contains a query string or fragment, uses `git://`, or points to a forge whose HTTPS and SSH path schemas differ: Azure DevOps (cloud host, `azure-devops` forge override, or a `_git` path segment) or self-hosted Bitbucket
- **THEN** neither protocol option is selected and the selector is disabled

#### Scenario: SSH-over-443 hosts convert to the forge's HTTPS host
- **GIVEN** the URL input is `ssh://git@ssh.github.com:443/org/repo.git`
- **WHEN** the user selects HTTPS in the protocol selector
- **THEN** the URL input updates to `https://github.com/org/repo.git`

### Requirement: The editor warns before replacing a separate push URL

Saving a new URL repoints a remote's separate push URL as well. When the URL input was changed on a remote whose push URL differs from its fetch URL, the editor SHALL warn that saving replaces the push URL and name that URL.

#### Scenario: Protocol switch on a remote with a separate push URL
- **GIVEN** `origin` fetches from `https://github.com/org/repo.git` and pushes to `https://github.com/alice/repo.git`
- **WHEN** the user selects SSH in the protocol selector
- **THEN** a warning says that saving also replaces the push URL `https://github.com/alice/repo.git`

### Requirement: An unedited protocol toggle is reversible

Toggling the protocol and then toggling back without editing the converted URL SHALL restore the exact previous URL, including its port and username. Once the converted URL is edited, toggling SHALL convert the edited text instead.

#### Scenario: Toggling back restores the original URL exactly
- **GIVEN** the URL input is `https://alice@git.example.com:8443/org/repo.git`
- **WHEN** the user selects SSH and then HTTPS without editing the URL in between
- **THEN** the URL input is `https://alice@git.example.com:8443/org/repo.git` again

#### Scenario: Editing the converted URL discards the remembered original
- **GIVEN** the user switched `ssh://git@git.example.com:2222/org/repo.git` to HTTPS and then changed the path to `org/other.git`
- **WHEN** the user selects SSH
- **THEN** the URL is converted from the edited text to `git@git.example.com:org/other.git`

### Requirement: Protocol conversion handles explicit ports and IPv6 hosts

HTTP(S) URLs with a non-default port or an IPv6 host SHALL convert to `ssh://git@<host>[:<port>]/<path>`, keeping IPv6 brackets, with a non-blocking port-check hint when an HTTP port is carried over. A scheme's default port SHALL be treated as no port. SSH URLs SHALL drop the SSH port and keep IPv6 brackets when converted to HTTPS.

#### Scenario: HTTPS URL with explicit port converts to ssh:// with a port hint
- **GIVEN** the URL input is `https://git.example.com:8443/org/repo.git`
- **WHEN** the user selects SSH in the protocol selector
- **THEN** the URL updates to `ssh://git@git.example.com:8443/org/repo.git`
- **AND** a hint prompts the user to verify the SSH port

#### Scenario: Default HTTPS port is not carried into SSH
- **GIVEN** the URL input is `https://github.com:443/org/repo.git`
- **WHEN** the user selects SSH in the protocol selector
- **THEN** the URL updates to `git@github.com:org/repo.git` with no port hint

#### Scenario: SSH URL with explicit port converts to HTTPS dropping the port
- **GIVEN** the URL input is `ssh://git@git.example.com:2222/org/repo.git` with no Web URL override
- **WHEN** the user selects HTTPS in the protocol selector
- **THEN** the URL updates to `https://git.example.com/org/repo.git`

#### Scenario: IPv6 remote round-trips with brackets preserved in both protocols
- **GIVEN** the URL input is `https://[::1]/org/repo.git`
- **WHEN** the user selects SSH in the protocol selector
- **THEN** the URL updates to `ssh://git@[::1]/org/repo.git`
- **WHEN** the user selects HTTPS in the protocol selector
- **THEN** the URL updates back to `https://[::1]/org/repo.git`

### Requirement: Protocol conversion handles self-hosted reverse-proxy subpaths

A draft Web URL override SHALL affect conversion only when its hostname equals the hostname in the URL input. Converting to HTTPS SHALL apply a matching override without duplicating its subpath. Converting to SSH SHALL strip the subpath given by a matching override or, for a remote classified as Gitea or Forgejo, inferred from the current URL input.

#### Scenario: Self-hosted Gitea remote with reverse-proxy subpath round-trips cleanly
- **GIVEN** a remote with Web URL override `https://git.example.com:8443/gitea` and SSH URL `ssh://git@git.example.com:2222/org/repo.git`
- **WHEN** the user switches to HTTPS
- **THEN** the URL updates to `https://git.example.com:8443/gitea/org/repo.git`
- **WHEN** the user switches back to SSH
- **THEN** the URL is restored to `ssh://git@git.example.com:2222/org/repo.git`, keeping the original SSH port

#### Scenario: Gitea subpath is stripped when starting from HTTPS
- **GIVEN** the URL input is `https://gitea.example.com/git/org/repo.git`, classified as Gitea, with no Web URL override
- **WHEN** the user selects SSH in the protocol selector
- **THEN** the URL updates to `git@gitea.example.com:org/repo.git`

#### Scenario: Editing a remote URL to another host does not apply the previous host's Web root
- **GIVEN** `origin` is saved as `https://github.com/org/repo.git` (with no Web URL override) and its inline editor is open
- **WHEN** the user replaces the URL input with `git@gitlab.com:team/app.git` and selects HTTPS
- **THEN** the URL updates to `https://gitlab.com/team/app.git` rather than `https://github.com/team/app.git`

### Requirement: Redacted remote URLs cannot be converted or persisted

A remote URL containing a redacted credential placeholder (`***` as the username, password, or token query parameter value) MUST be marked invalid in the remote editors with a message explaining why, and MUST disable protocol switching and saving that URL. Forge settings SHALL stay savable while the URL is unedited. It MUST be rejected as a clone URL and by git write-operand validation so the placeholder is never written to `.git/config`.

#### Scenario: Token-in-username redacted URL is blocked from conversion and saving
- **GIVEN** a repository remote whose legacy token URL was redacted on read to `https://***@github.com/org/repo.git`
- **WHEN** the user opens its inline editor
- **THEN** the editor explains that redacted credentials cannot be saved or converted, the HTTPS/SSH selector is disabled, and Save stays disabled for the URL until the user replaces it with a clean one
- **AND** changing only the forge type or Web URL can still be saved, without writing the remote URL

#### Scenario: Redacted placeholder is rejected at the write boundary
- **WHEN** a write operation attempts to set or add a remote URL containing `https://***@github.com/org/repo.git`, `https://github.com/org/repo.git?oauth_access_token=***`, or `https://github.com/org/repo.git?ACCESS_TOKEN=***`
- **THEN** the backend refuses the write before invoking git and leaves `.git/config` unchanged

### Requirement: Redaction checks do not affect configured remotes

Rejecting redacted input MUST NOT change how an already configured remote is classified, authenticated, fetched from, or pushed to.

#### Scenario: A configured remote with a redacted URL keeps its provider
- **GIVEN** a configured remote is read back as `https://***@github.com/org/repo.git`
- **WHEN** its card is shown in Repository settings
- **THEN** it is still identified as a GitHub remote with pull-request support and its transport authentication resolves as before

#### Scenario: Existing remotes with raw query tokens keep working
- **GIVEN** a remote configured outside GitLane as `https://git.example.com/org/repo.git?private_token=<token>`
- **WHEN** the user force-pushes with lease to that remote
- **THEN** the redaction check does not block the push

### Requirement: Changing or removing the default remote resets provider and pull-request state

When the user removes a remote that provides pull requests, or saves a change to its effective host, repository path, or forge, GitLane SHALL clear pull-request lists and per-PR caches before refreshing, even if the new remote fails to load or has no pull-request support. Such a remote is the default, matches the resolved pull-request repository, or is the first on a recognised forge.

#### Scenario: Repointing default remote to a different repository resets and reloads PRs cleanly
- **GIVEN** the repository's default remote `origin` points to `https://github.com/org/repo-a.git` with pull requests and PR details already loaded
- **WHEN** the user edits `origin` to `git@github.com:org/repo-b.git` and saves
- **THEN** prior pull-request lists and per-PR caches from `org/repo-a` are cleared before reloading against `org/repo-b`
- **AND** if loading PRs for `org/repo-b` fails or `org/repo-b` uses an unsupported forge, `org/repo-a`'s pull requests are not retained on screen

#### Scenario: Repointing a non-default remote that provides the pull requests
- **GIVEN** `origin` is the default remote and `gh repo set-default` selected `upstream`
- **WHEN** the user repoints or removes `upstream`
- **THEN** the loaded pull requests are cleared before reloading
