## ADDED Requirements

### Requirement: Date / Time column supports optional time-of-day display

The commit history MUST allow users to toggle whether the Date / Time column displays the commit time of day alongside the date via a persisted `Show time` option in the column checklist (both the toolbar popover and header context menu). The option MUST default to off, MUST be disabled while the Date / Time column is hidden, and MUST be restored to off by Reset to default.

#### Scenario: Enabling Show time appends localized hour and minute to commit dates
- **WHEN** the user checks `Show time` in the column checklist while the Date / Time column is visible
- **THEN** commit and stash-context rows display the localized time of day alongside the date (including the year for non-current years) in the user's local timezone

#### Scenario: Show time is disabled while Date / Time column is hidden
- **WHEN** the user unchecks the Date / Time column in the column checklist
- **THEN** the `Show time` toggle is disabled and cannot be interacted with until Date / Time is re-enabled

#### Scenario: Show time preference persists across restarts and resets to default
- **WHEN** the user enables `Show time` and restarts GitLane
- **THEN** `Show time` remains enabled
- **AND** clicking Reset to default turns `Show time` back off

### Requirement: Dragging column resize handles previews smoothly and commits on release

Dragging any resizable graph column edge (Branch / Tag, Graph, Author, Date / Time, or SHA) MUST update the visual column width smoothly during the drag without persisting intermediate values on every pointer move, and MUST commit and persist the final clamped width once when the pointer is released. Pressing Escape during a drag MUST cancel the drag and restore the starting width. Keyboard arrow resizing MUST continue to apply immediately per keypress.

#### Scenario: Dragging a column edge updates visually and persists once on release
- **WHEN** the user drags the Author column resize handle across multiple pointer-move events and releases the pointer
- **THEN** the column width previews smoothly during the drag and commits the final clamped width once on pointer release

#### Scenario: Pressing Escape cancels an in-progress column resize drag
- **WHEN** the user starts dragging a column resize handle and presses Escape before releasing
- **THEN** the column returns to its width before the drag started and no width change is persisted

#### Scenario: Keyboard resizing remains immediate
- **WHEN** the user focuses a column resize handle and presses ArrowLeft or ArrowRight (with or without Shift)
- **THEN** the column width steps immediately and persists as before

## MODIFIED Requirements

### Requirement: Column preferences persist across sessions and can be reset in one click

Column visibility, the `Show time` Date / Time display option, and user-resized column widths MUST persist across application restarts and repository switches. Reset to default MUST stay enabled whenever visibility, `Show time`, or any saved column width differs from defaults, and clicking it MUST restore default visibility (`Graph`, `Commit message`, `Date / Time`), turn `Show time` off, and restore default widths.

#### Scenario: Custom columns survive reload
- **WHEN** the user enables Author and SHA and restarts GitLane
- **THEN** Author and SHA remain visible with their saved widths

#### Scenario: Reset stays enabled when only a saved column width differs from defaults
- **WHEN** the user resizes Date and then restores the default three visible columns
- **THEN** Reset remains enabled until clicked, and clicking Reset restores the default Date width

#### Scenario: Reset stays enabled when only Show time differs from default
- **WHEN** the user enables `Show time` while keeping the default three visible columns and default widths
- **THEN** Reset remains enabled until clicked, and clicking Reset turns `Show time` back off

#### Scenario: Reset to default restores the initial three-column layout
- **WHEN** the user clicks Reset to default while viewing customized columns
- **THEN** visibility resets to Graph, Commit message, and Date / Time, `Show time` resets to off, the sticky column header hides, and inline ref pills are restored
