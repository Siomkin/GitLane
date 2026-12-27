# Spec Delta

## ADDED Requirements

### Requirement: Two selected commits open the accumulated range by default

When exactly two commits and no uncommitted changes are selected, the inspector SHALL offer a `Range | Merged` switch, with Range first and active by default. Range SHALL show the net change between the two commits, including every commit between them. GitLane SHALL remember the user's choice for later two-commit selections, across repositories and restarts. When the two commits cannot be placed on the loaded graph, the inspector SHALL show Merged without the switch.

#### Scenario: Picking two commits with a gap
- **GIVEN** a linear history `P → A → B → C` and no earlier choice of view
- **WHEN** the user selects A and ⌘/Ctrl-clicks C
- **THEN** the inspector opens in Range and shows the change from P to C, including B's edits

#### Scenario: The range starts at the first commit
- **GIVEN** a history whose first commit adds a file
- **WHEN** the user selects the first commit and a later one and the inspector shows Range
- **THEN** the first commit's file is in the diff, and the first commit is in the commit list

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

### Requirement: Three or more selected commits always show the merged view

When three or more commits and no uncommitted changes are selected, the inspector SHALL show the Merged view of exactly the selected commits, without a `Range | Merged` switch, whatever view is remembered for two commits. Selecting three or more commits SHALL NOT change the remembered view.

#### Scenario: Growing and shrinking a selection
- **GIVEN** two commits are selected and Range is showing
- **WHEN** the user adds a third commit and then removes it
- **THEN** the inspector shows Merged without a switch for three commits, and Range again for two

#### Scenario: Shift selection that catches another branch
- **GIVEN** commits A to C on one branch, with a commit X from another branch shown between them
- **WHEN** the user Shift-selects from A to C
- **THEN** the inspector shows the Merged view of every selected commit, X and A included

### Requirement: The range inspector lists every commit in the range

The Range inspector SHALL list the commits that make up the range, newest first, and SHALL mark in text each one the user did not select. For commits on separate branches, the list SHALL include the commits found on only one side, from both sides. When some of the range is outside the loaded graph, the inspector SHALL state how many commits are not shown.

#### Scenario: A commit between the picks
- **GIVEN** a linear history `P → A → B → C`
- **WHEN** the user selects A and C and the inspector shows Range
- **THEN** the list shows C, B and A, and only B is marked as not selected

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

### Requirement: A failed range recovers when the repository refreshes

When loading the range on screen has failed, the next refresh of the repository SHALL load it again. A range that loaded successfully SHALL NOT be loaded again for the same two commits.

#### Scenario: The connection comes back
- **GIVEN** two commits are selected and Range shows an error because the connection was lost
- **WHEN** the connection is back and the user refreshes the repository
- **THEN** the inspector shows the range without the user selecting the commits again
