# inspector-panel Specification

## Purpose

Defines the layout, responsiveness, and identity controls of the right-hand inspector panel header so commit identity, checkout, and view-switching controls remain clear and non-overlapping at every supported panel width.

## Requirements

### Requirement: Commit identity pill stays compact in the inspector header

When a commit is selected on the Details tab, the right-panel header SHALL display the commit's short SHA alongside a commit glyph without a redundant text prefix, and clicking it SHALL copy the full commit SHA with visual confirmation. When a stash is selected, the pill SHALL display the stash icon and stash label.

#### Scenario: Viewing a selected commit in the inspector header

- **WHEN** the user selects a commit on the Details tab
- **THEN** the header pill shows a commit glyph and the short SHA (without a "commit " text prefix) and clicking it copies the full commit SHA

#### Scenario: Viewing a selected stash in the inspector header

- **WHEN** the user selects a stash on the Details tab
- **THEN** the header pill shows the stash icon and stash label and does not show a Checkout button

### Requirement: Inspector header controls never overlap at narrow panel widths

The right-panel header SHALL remain a single `48px` row without overlapping the `Details | Files` view switcher down to the panel's `280px` minimum width. Below `370px` panel width, the `Checkout` action SHALL collapse to an icon-only button with an accessible name and tooltip; at `370px` and wider, it SHALL display its full `Checkout` text label.

#### Scenario: Narrow right panel below 370px

- **WHEN** the right panel is resized to a width between `280px` and `369px` with a commit selected
- **THEN** the `Checkout` button renders as an icon-only control with an accessible `Checkout` name and tooltip, and no header control overlaps the `Details | Files` toggle

#### Scenario: Wide right panel at or above 370px

- **WHEN** the right panel is `370px` or wider with a commit selected
- **THEN** the `Checkout` button displays its full `Checkout` label beside the short SHA pill without colliding with the `Details | Files` toggle

### Requirement: Right inspector panel collapses via a non-distracting seam control and persists state

The right-hand inspector panel SHALL collapse into a `44px` vertical utility rail via a floating collapse button anchored at the top of the vertical resizer seam between the center workspace and the right panel. At rest it SHALL stay invisible so it does not distract the user or reduce header width; hovering the seam after a short delay or focusing via keyboard SHALL reveal it, and expanding from the rail SHALL restore the persisted width.

#### Scenario: Collapsing the right panel from the hover-reveal seam button

- **WHEN** the right panel is expanded, the user hovers the vertical resizer seam (or focuses the collapse control via keyboard), and clicks the floating collapse button
- **THEN** the full inspector panel and interactive drag resizer are replaced by a `6px` gutter and the `44px` slim utility rail, the center workspace expands to fill the reclaimed width, the right-panel header layout remains unchanged when expanded, and the collapsed preference is persisted (with corrupt storage degrading safely to expanded)

#### Scenario: Collapse control does not interfere with resizing or normal reading

- **WHEN** the user reads or interacts inside the graph or right inspector panel, or drags the vertical resizer seam
- **THEN** the floating collapse button stays hidden and clicking it never initiates a resize drag

#### Scenario: Expanding the right panel from the rail

- **WHEN** the right panel is collapsed and the user clicks the expand button at the top of the slim utility rail
- **THEN** the full inspector panel and drag resizer reappear at the user's previously stored width

### Requirement: Slim utility rail surfaces live status and direct view jumps

While collapsed, the `44px` utility rail SHALL show a working-changes button with an amber distinct-file count badge when dirty, a Details button with the active selection's changed-file count badge, a Files button for the repository tree browser, and a bottom readout with stacked addition/deletion stats and compact selection identity. Clicking any view icon SHALL expand the panel directly to that view while respecting unsaved inline draft guards.

#### Scenario: Jumping from the collapsed rail to Working Changes

- **WHEN** the repository has uncommitted or conflicted changes, the right panel is collapsed, and the user clicks the WIP button with its count badge on the rail
- **THEN** the guarded WIP selection runs, the right panel expands showing the Working Changes inspector on the `Details` tab

#### Scenario: Jumping from the collapsed rail to Details or Files

- **WHEN** a commit, stash, or multi-commit selection is active, the right panel is collapsed, and the user clicks the Details button (or the Files button) on the rail
- **THEN** the right panel expands with the `Details` tab (or the `Files` repository-tree tab) active, and the Files button does not show a commit-diff file count badge

#### Scenario: Viewing commit or selection diff stats on the collapsed rail

- **WHEN** a commit, stash, range, or multi-commit selection with non-zero text line changes is active and the right panel is collapsed
- **THEN** the bottom of the rail displays stacked `+N` / `-M` line counts (omitted when zero/binary-only) and compact identity (4-char SHA, stash index, or range/multi-commit indicator) without requiring the user to expand the panel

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

### Requirement: A failed range recovers when the repository refreshes

When loading the range on screen has failed, the next refresh of the repository SHALL load it again. A range that loaded successfully SHALL NOT be loaded again for the same two commits.

#### Scenario: The connection comes back
- **GIVEN** two commits are selected and Range shows an error because the connection was lost
- **WHEN** the connection is back and the user refreshes the repository
- **THEN** the inspector shows the range without the user selecting the commits again
