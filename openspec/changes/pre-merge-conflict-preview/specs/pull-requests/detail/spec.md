## ADDED Requirements

### Requirement: PR detail header previews base-branch merge conflicts

When a pull request's local base ref is ahead of the checked-out PR head, GitLane SHALL show how many commits the base is ahead and whether merging the base into the PR branch would conflict, without altering the working tree.

#### Scenario: Base branch is ahead with conflicts
- **GIVEN** an open PR whose base branch has 4 new commits that conflict in 2 files
- **WHEN** the user views the PR detail header
- **THEN** a warning indicator reports that the base is 4 commits ahead and 2 files would conflict
- **AND** opening the preview shows the conflicting paths and offers a direct action to start the merge and open the conflict workspace

#### Scenario: Base branch is ahead cleanly
- **GIVEN** an open PR whose base branch has new commits with no conflicting changes
- **WHEN** the user views the PR detail header
- **THEN** no conflict warning appears
