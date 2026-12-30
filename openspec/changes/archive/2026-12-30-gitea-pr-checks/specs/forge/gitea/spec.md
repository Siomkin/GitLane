# Spec Delta

## ADDED Requirements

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
