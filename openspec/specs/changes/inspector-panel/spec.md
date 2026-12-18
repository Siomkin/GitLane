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
