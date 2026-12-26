# changes/patch-staging Delta

## ADDED Requirements

### Requirement: One unstaged hunk can be discarded in the Staging area

The Staging area SHALL offer "Discard hunk" beside "Stage hunk" on each unstaged hunk. After the user
confirms, GitLane MUST restore that hunk to its index content in the working tree. The index and every
other hunk MUST stay as they were. The action SHALL NOT be offered on staged hunks or on a newly added
file, and SHALL be unavailable whenever staging the hunk is.

#### Scenario: Discard one of two hunks
- **WHEN** a file has two unstaged hunks and the user discards the second and confirms
- **THEN** the working-tree file keeps the first change and loses the second
- **AND** the index is unchanged

#### Scenario: Hunk on top of a staged change
- **WHEN** a line is staged, then edited again, and the user discards the unstaged hunk
- **THEN** the working-tree line goes back to the staged version
- **AND** the staged change stays staged

#### Scenario: Cancelled
- **WHEN** the user presses "Discard hunk" and cancels the confirmation
- **THEN** nothing changes

#### Scenario: File edited after the diff was shown
- **WHEN** the hunk changed on disk after it was displayed and the user confirms the discard
- **THEN** GitLane refuses, asks the user to refresh, and modifies nothing

#### Scenario: Newly added file
- **WHEN** an unstaged diff shows a file that is new to the index
- **THEN** "Discard hunk" is not offered, and a request for it is refused without deleting the file
