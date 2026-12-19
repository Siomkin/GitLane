# Spec Delta

## ADDED Requirements

### Requirement: Right inspector panel can collapse and expand with persistence

The right-hand inspector panel SHALL provide a collapse button at the right edge of its header that folds the panel into a `44px` vertical utility rail and gives the freed horizontal space to the commit graph. Expanding from the rail SHALL restore the user's previous panel width, and the collapsed state SHALL persist across app restarts.

#### Scenario: Collapsing the right panel

- **WHEN** the user clicks the collapse button in the right panel header
- **THEN** the full inspector panel and its drag resizer are replaced by the `44px` slim utility rail, the center commit graph expands to fill the reclaimed width, and the collapsed preference is persisted

#### Scenario: Expanding the right panel

- **WHEN** the right panel is collapsed and the user clicks the expand button at the top of the slim utility rail
- **THEN** the full inspector panel and drag resizer reappear at the user's previously stored width

### Requirement: Slim utility rail surfaces live status and direct view jumps

While collapsed, the `44px` utility rail SHALL show a live uncommitted-changes indicator with its file count badge when the working tree is dirty, a commit-details button, a files button with the selected commit's changed-file count badge, and compact diff line stats (`+N` / `-M`) with the short commit SHA when a commit is selected. Clicking any view icon SHALL expand the panel directly to that view.

#### Scenario: Jumping from the collapsed rail to Working Changes

- **WHEN** the repository has uncommitted changes, the right panel is collapsed, and the user clicks the WIP button with its count badge on the rail
- **THEN** the right panel expands showing the Working Changes inspector

#### Scenario: Jumping from the collapsed rail to the Files tab

- **WHEN** a commit with changed files is selected, the right panel is collapsed, and the user clicks the Files button on the rail
- **THEN** the right panel expands with the `Files` tab active

#### Scenario: Viewing commit diff stats on the collapsed rail

- **WHEN** a commit is selected and the right panel is collapsed
- **THEN** the bottom of the rail displays the commit's stacked addition/deletion counts and compact short SHA without requiring the user to expand the panel
