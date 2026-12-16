# Spec Delta: conflicts/resolution

## ADDED Requirements

### Requirement: Non-sequencer index conflicts open the conflict workspace

When the repository index contains unmerged entries and no git sequencer operation, worktree-handoff carry, or read-only advisory (`git am` or `git bisect`) is active, GitLane MUST open the conflict workspace with every unmerged path listed for resolution.

#### Scenario: Stash apply leaves text and modify/delete conflicts
- **GIVEN** a clean repository with a stash whose changes conflict with HEAD on a modified file and a deleted file
- **WHEN** the user applies the stash (with or without `--index`) or pops the stash
- **THEN** GitLane opens the conflict workspace listing both conflicted paths without displaying a raw git failure toast, and the user can resolve the text conflict in the hunk editor or with AI and resolve the modify/delete conflict via the side picker

#### Scenario: Terminal command leaves unmerged index entries
- **GIVEN** a repository with no active sequencer state or read-only advisory
- **WHEN** an external command such as `git stash apply`, `git apply -3`, or `git checkout -m` leaves unmerged entries in the index
- **THEN** GitLane detects the unmerged paths on refresh and opens the conflict workspace

#### Scenario: Read-only advisory stays read-only
- **GIVEN** a `git am` operation is in progress and has left unmerged index entries
- **WHEN** GitLane reads the repository operation status
- **THEN** GitLane keeps the read-only advisory banner and does not take over the center pane with the conflict workspace

### Requirement: Non-sequencer conflicts exit automatically when the last file is staged

For non-sequencer unmerged conflicts, the conflict workspace banner MUST NOT display sequencer actions (Abort, Skip, or Continue). Resolving and staging the final unmerged path MUST return the repository to the normal working tree view with the resolved files staged.

#### Scenario: Banner hides sequencer buttons for unmerged conflicts
- **GIVEN** the conflict workspace is open for non-sequencer unmerged index conflicts
- **WHEN** the user views the conflict banner
- **THEN** the banner shows the remaining unresolved conflict count and does not show Abort, Skip, or Continue buttons

#### Scenario: Staging the last conflicted file exits the conflict workspace
- **GIVEN** two unmerged files from a stash apply are open in the conflict workspace
- **WHEN** the user resolves and stages both files
- **THEN** the conflict workspace closes automatically and the normal workspace shows the resolved files as staged

#### Scenario: Conflicted stash pop preserves the stash
- **GIVEN** the user runs Pop on a stash that conflicts with HEAD
- **WHEN** the user resolves and stages every conflicted file in the conflict workspace
- **THEN** the original stash remains on the stash stack until the user drops it explicitly
