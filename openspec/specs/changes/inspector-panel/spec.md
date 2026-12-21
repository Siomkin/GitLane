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
