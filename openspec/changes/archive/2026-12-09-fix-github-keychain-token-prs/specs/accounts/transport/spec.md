# Spec Delta

## ADDED Requirements

### Requirement: Pull requests on a bare GitHub HTTPS remote follow the selected keychain token

When a repository's default remote is a GitHub HTTPS URL with no username and a saved keychain token is selected for that host, pull-request operations MUST authenticate with that keychain token rather than falling back to a stale stored GitHub CLI account binding.

#### Scenario: Stale CLI binding exists when a keychain token is active

- **GIVEN** a repository whose default remote is `https://github.com/org/repo.git` (no URL username) has a legacy stored GitHub CLI binding for `octocat`
- **WHEN** a GitHub keychain token is saved for `github.com` so the remote picker and git transport resolve to that keychain token, and the user opens the pull requests view
- **THEN** pull requests authenticate with the selected keychain token rather than the legacy GitHub CLI binding

#### Scenario: Explicit URL username still binds the GitHub CLI account

- **GIVEN** a repository whose default remote is `https://octocat@github.com/org/repo.git` and a GitHub keychain token is also saved for `github.com`
- **WHEN** the user opens the pull requests view
- **THEN** pull requests authenticate with the `octocat` GitHub CLI account pinned in the remote URL

#### Scenario: SSH remote keeps its stored GitHub CLI PR binding

- **GIVEN** a repository whose default remote uses SSH (`git@github.com:org/repo.git`) with a stored GitHub CLI PR binding and a saved keychain token for `github.com`
- **WHEN** the user opens the pull requests view
- **THEN** pull requests continue using the stored GitHub CLI binding
