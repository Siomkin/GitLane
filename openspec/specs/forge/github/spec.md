## Purpose

GitLane performs GitHub pull-request operations with the token of the account the repository is bound to. This capability fixes what GitLane guarantees about where that token goes: only to the repository and host GitLane validated for the account.

## Requirements

### Requirement: A bound account's token reaches only the validated repository

Every GitHub operation GitLane performs with a bound account's token MUST name the repository and host GitLane validated for that account. The target MUST NOT be inferred by the tool from repository-controlled configuration (remote URLs, `remote.*.gh-resolved`) after the token has been supplied. This holds for extension-backed operations (stack linking) as much as for core pull-request commands.

#### Scenario: Stack link in a repository with a second forge remote

- **WHEN** the repository's configuration names `origin` on `github.com` and an `upstream` remote on another host marked as the resolved base, and the user links a stack of pull requests just created on `github.com`
- **THEN** the link is applied to the `github.com` repository GitLane validated
- **AND** the bound account's token is presented to no other host

#### Scenario: Stack link with an ambient repository override

- **WHEN** GitLane was launched from a shell that exports `GH_REPO` or `GH_HOST` naming a different repository or host, and the user links a stack
- **THEN** the link is applied to the repository GitLane validated and the exported value is ignored

#### Scenario: Stack link when the extension is absent

- **WHEN** the user links a stack and the `gh stack` extension is not installed
- **THEN** GitLane reports that the pull request was created but linking needs the extension, naming the install command, and no token is presented anywhere else

#### Scenario: Enterprise host

- **WHEN** the repository is bound to an account on a GitHub Enterprise Server host and the user links a stack
- **THEN** the operation targets that host's validated repository and the token is scoped to that host

### Requirement: GitHub write failures name the repository's host and account

An authentication failure from any GitHub pull-request operation on an open repository,
read or write, SHALL name that repository's host and the bound account, never a default
host.

#### Scenario: Merge on GitHub Enterprise with a revoked token
- **WHEN** the repository is on `ghe.example.com`, bound to login `jdoe`, and `gh pr merge` fails with an authentication error
- **THEN** the error tells the user to authenticate `jdoe` on `ghe.example.com`, and does not mention `github.com`

#### Scenario: Reads and writes agree
- **WHEN** a list read and an approve on the same repository both fail authentication
- **THEN** both errors name the same host and account

### Requirement: The create-PR dialog offers the repository's collaborators as reviewers

For a GitHub or GitHub Enterprise repository, GitLane SHALL fetch reviewer candidates from that repository's collaborator list on the repository's own host. A failed lookup MAY show no picker, but a valid repository MUST NOT always yield an empty list.

#### Scenario: Collaborators are listed on github.com
- **WHEN** a user with push access opens the create-PR dialog for `github.com/octo/app`
- **THEN** the reviewer picker lists the collaborators GitHub returns for `octo/app`

#### Scenario: Collaborators are listed on GitHub Enterprise
- **WHEN** a user with push access opens the create-PR dialog for a repository on `ghe.example.test`
- **THEN** the request goes to that host's API for `owner/name` and the picker lists its collaborators

### Requirement: Rejected GitHub keychain tokens report a token error instead of gh auth login

When a GitHub pull-request read or write runs with a GitLane keychain token and GitHub rejects the token for authentication or missing token scopes, GitLane MUST report that the saved keychain token for that account and host was rejected and direct the user to update the token in Settings → Accounts or switch the remote's account. The message MUST NOT suggest running `gh auth login` or `gh auth refresh` and MUST NOT contain the token value.

#### Scenario: Listing pull requests with an expired or revoked keychain token

- **GIVEN** a GitHub repository on `github.com` using a saved keychain token for `alice`
- **WHEN** listing pull requests fails with an authentication error (`HTTP 401: Bad credentials`)
- **THEN** GitLane reports that the saved keychain token for `@alice` on `github.com` was rejected and directs the user to Settings → Accounts or Repository → Remote access
- **AND** the message does not mention `gh auth login`

#### Scenario: Write operation on GitHub Enterprise with a rejected keychain token

- **GIVEN** a GitHub Enterprise repository on `ghe.example.com` using a saved keychain token for `jdoe`
- **WHEN** merging or approving a pull request fails with an authentication error
- **THEN** GitLane names `@jdoe` and `ghe.example.com` in the keychain-token error
- **AND** the message does not mention `github.com` or `gh auth login`

#### Scenario: Keychain token missing required API scopes or PR permission

- **GIVEN** a GitHub repository on `github.com` using a saved keychain token for `alice`
- **WHEN** a pull-request operation fails because the token lacks pull-request permissions (`Resource not accessible by personal access token`, `HTTP 403`, or a `gh auth refresh` scope error)
- **THEN** GitLane reports that the saved keychain token for `@alice` on `github.com` does not allow pull requests, names the required fine-grained (`Pull requests: Read`) and classic (`repo`) permissions, and directs the user to Settings → Accounts or Repository → Remote access
- **AND** the pull-request error panel offers direct "Update token" and "Switch account" actions
- **AND** the message does not tell the user to run `gh auth refresh` or `gh auth login`

#### Scenario: GitHub CLI account failure keeps gh auth login guidance

- **GIVEN** a GitHub repository bound to a signed-in GitHub CLI account `alice` on `github.com`
- **WHEN** listing pull requests fails with an authentication error
- **THEN** GitLane continues to report that `@alice` is not authenticated for `github.com` and suggests `gh auth login --hostname github.com`
