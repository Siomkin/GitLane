## ADDED Requirements

### Requirement: PR detail header previews base-branch merge conflicts

When the local branch named by a pull request is at the pull request's head commit and the base is ahead of it, GitLane SHALL show how many commits the base is ahead and whether merging the base into the PR branch would conflict, without altering the working tree.

#### Scenario: Base branch is ahead with conflicts
- **GIVEN** an open PR whose base branch has 4 new commits that conflict in 2 files
- **WHEN** the user views the PR detail header
- **THEN** a warning indicator reports that the base is 4 commits ahead and 2 files would conflict
- **AND** opening the preview shows the conflicting paths and offers a direct action to start the merge and open the conflict workspace

#### Scenario: Base branch is ahead cleanly
- **GIVEN** an open PR whose base branch has new commits with no conflicting changes
- **WHEN** the user views the PR detail header
- **THEN** no conflict warning appears

#### Scenario: Local branch is not the PR's head
- **GIVEN** a fork's PR whose branch shares its name with an unrelated local branch, or a local PR branch that is behind the pushed one
- **WHEN** the user views the PR detail header
- **THEN** no conflict preview or merge action is shown for that local branch
