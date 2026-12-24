# Spec Delta

## ADDED Requirements

### Requirement: An incomplete hand-off names every change left in a stash

When a hand-off moves the branch but cannot re-apply the source worktree's changes, and the destination's own uncommitted changes were set aside first, the result SHALL say that the destination's changes are also kept in a stash. Neither stash SHALL be dropped by the hand-off.

#### Scenario: Source changes cannot be re-applied

- **WHEN** the user hands off `feature` to a worktree with uncommitted changes, and re-applying the source's changes fails because an untracked file is already there
- **THEN** the result says that both the carried changes and the destination's own changes are kept in stashes
- **AND** both stashes are still in the stash list

#### Scenario: Source changes conflict

- **WHEN** re-applying the source's changes leaves conflicts and the destination's own changes were set aside
- **THEN** the result asks the user to resolve the carried changes and says that the destination's own changes are kept in a stash
- **AND** finishing the carry does not drop the destination's stash

#### Scenario: Destination was clean

- **WHEN** re-applying the source's changes fails and the destination had no uncommitted changes
- **THEN** the result mentions only the carried changes

## MODIFIED Requirements

### Requirement: A live git process keeps the index lock from being removed

GitLane MUST NOT remove `index.lock` while a non-daemon `git` process is running, even when the lock is old and no process has it open. If this cannot be determined, the lock MUST be treated as live. Checking for open handles and for running processes MUST each be time-limited, and a check that runs out of time MUST count as undetermined.

#### Scenario: A pre-commit hook is running

- **WHEN** a `git commit -a` in a terminal is running a pre-commit hook that outlasts the staleness threshold and the user chooses to remove the lock in GitLane
- **THEN** the lock is left in place and the user is told a git process is still running

#### Scenario: A genuinely stranded lock

- **WHEN** an old `index.lock` exists, no process has it open, and no git process is running
- **THEN** the lock can be removed and the operation retried

#### Scenario: The process check fails

- **WHEN** the running-process check cannot complete
- **THEN** the lock is left in place

#### Scenario: The open-file check hangs

- **WHEN** the check for processes holding the lock open does not finish within its time limit
- **THEN** the check is stopped, the lock is left in place, and the user is told that GitLane could not tell whether it is in use
- **AND** later writes in that repository are not blocked by the check
