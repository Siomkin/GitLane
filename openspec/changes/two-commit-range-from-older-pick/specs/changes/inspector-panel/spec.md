# Spec Delta

## MODIFIED Requirements

### Requirement: Two selected commits open the accumulated range by default

When exactly two commits and no uncommitted changes are selected, the inspector SHALL offer a `Range | Merged` switch, with Range first and active by default. Range SHALL show the same change as `git diff <older> <newer>` for any two commits, including every commit between them. GitLane SHALL remember the user's choice for later two-commit selections, across repositories and restarts. When the two commits cannot be placed on the loaded graph, the inspector SHALL show Merged without the switch.

#### Scenario: Picking two commits with a gap
- **GIVEN** a linear history `P → A → B → C` and no earlier choice of view
- **WHEN** the user selects A and ⌘/Ctrl-clicks C
- **THEN** the inspector opens in Range and shows the change from A to C, including B's edits and without A's own

#### Scenario: The range starts at the first commit
- **GIVEN** a history whose first commit adds a file
- **WHEN** the user selects the first commit and a later one and the inspector shows Range
- **THEN** the first commit's file is not in the diff, because the first commit is the baseline

#### Scenario: Two neighbouring commits
- **GIVEN** a linear history `P → A → B`
- **WHEN** the user selects A and B
- **THEN** Range shows only B's change, and Merged shows the changes of A and B together

#### Scenario: The choice is remembered for two commits
- **GIVEN** two commits are selected and Range is showing
- **WHEN** the user switches to Merged and later selects two other commits, even after a restart
- **THEN** the inspector opens in Merged

#### Scenario: Updating from a version that saved the old default
- **GIVEN** settings saved by an earlier version that hold the Merged view
- **WHEN** the user updates and selects two commits
- **THEN** the inspector opens in Range

#### Scenario: Reviewing from the keyboard follows the visible view
- **GIVEN** two commits are selected and Range is showing
- **WHEN** the user presses ⌘/Ctrl+Enter
- **THEN** the review shows the same range as the inspector

#### Scenario: Commits selected with uncommitted changes
- **WHEN** the user selects two commits together with the uncommitted-changes row
- **THEN** the inspector shows the change up to the working tree, with no `Range | Merged` switch

### Requirement: The range inspector lists every commit in the range

The Range inspector SHALL list the commits that make up the range, newest first, and SHALL mark in text each one the user did not select. The older commit, when the newer one descends from it, is the baseline and SHALL NOT be in the list; the header names it. For commits on separate branches, the list SHALL include the commits found on only one side, from both sides. When some of the range is outside the loaded graph, the inspector SHALL state how many commits are not shown.

#### Scenario: A commit between the picks
- **GIVEN** a linear history `P → A → B → C`
- **WHEN** the user selects A and C and the inspector shows Range
- **THEN** the list shows C and B, and only B is marked as not selected

#### Scenario: Another branch's commit shown between the picks
- **GIVEN** two commits on one branch, with a commit from an unmerged branch shown between them on the graph
- **WHEN** the user selects those two commits and the inspector shows Range
- **THEN** neither the list nor the diff includes the other branch's commit

#### Scenario: Two branch tips
- **GIVEN** two branches that split from the same commit, each with two commits of its own
- **WHEN** the user selects both tips and the inspector shows Range
- **THEN** the list shows all four commits, without the shared commit, and marks the two that are not tips

#### Scenario: Swapping the direction
- **WHEN** the user swaps the direction of the range
- **THEN** the list keeps the same commits, order and marks

#### Scenario: Part of the range is not loaded
- **GIVEN** a range of ten commits of which the loaded graph holds eight
- **WHEN** the inspector shows Range
- **THEN** the list shows those eight and the inspector states that two are not shown
