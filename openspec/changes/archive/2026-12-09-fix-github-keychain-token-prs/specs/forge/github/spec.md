# Spec Delta

## ADDED Requirements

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
