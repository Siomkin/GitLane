# graph/columns Specification

## Purpose

Defines customizable column visibility, layout alignment, and header presentation for the commit history graph so users can show or hide Branch / Tag, Graph, Commit message, Author, Date / Time, and SHA columns while preserving the clean headerless default layout.

## Requirements

### Requirement: Default commit history preserves the headerless three-column layout

By default, the commit history MUST display only Graph, Commit message, and Date / Time, with branch and tag pills rendered inline before the commit summary and without rendering a table column header row.

#### Scenario: First launch or reset state shows the headerless default
- **WHEN** the user opens a repository with default column settings
- **THEN** the commit history shows Graph, Commit message (with inline branch/tag pills), and Date / Time, and does not display a column header row above the commit rows

### Requirement: Users can toggle six commit history columns from the toolbar or header context menu

The commit history MUST allow users to toggle visibility individually for Branch / Tag, Graph, Commit message, Author, Date / Time, and SHA via both a Columns button in the commit-list toolbar and a right-click context menu on the header area. The toolbar Columns button MUST NOT display a badge or dot when non-default columns are selected. Toggling a column MUST take effect immediately and keep the checklist open so multiple columns can be toggled in one interaction.

#### Scenario: Opening the column checklist from the toolbar button
- **WHEN** the user clicks the Columns button in the commit-list toolbar
- **THEN** a checklist popover opens listing Branch / Tag, Graph, Commit message, Author, Date / Time, and SHA with their current checked states and a Reset action

#### Scenario: Opening the column checklist by right-clicking the header
- **WHEN** the user right-clicks the commit-list toolbar (when headerless) or the sticky column header (when visible)
- **THEN** a context menu opens with checkboxes for all six columns and a Reset to default action

#### Scenario: Toggling multiple columns in one pass
- **WHEN** the user checks Author and then checks SHA in the column checklist
- **THEN** both columns appear immediately in the commit list and the checklist remains open until dismissed by clicking outside or pressing Escape

#### Scenario: Toolbar button shows no customized badge
- **WHEN** the user enables or disables columns away from the default preset
- **THEN** the toolbar Columns button remains visually neutral without a dot or badge indicating a non-default configuration

### Requirement: Sticky column header auto-reveals only when columns are customized

The commit history MUST automatically reveal a compact sticky column header row listing the visible columns whenever the active column set differs from the default three-column preset, and MUST hide that column header row when the active column set matches the default preset.

#### Scenario: Enabling an extra column reveals the sticky header
- **WHEN** the user enables Author from the default three-column layout
- **THEN** a compact sticky column header appears above the commit rows showing Graph, Commit message, Author, and Date / Time aligned with the row cells

#### Scenario: Restoring the default preset collapses the sticky header
- **WHEN** the user selects Reset to default (or manually restores the default three columns)
- **THEN** the sticky column header disappears and the commit history returns to the headerless three-column layout

### Requirement: Branch / Tag column relocates ref pills into a dedicated left rail

When the Branch / Tag column is disabled, branch, tag, detached HEAD, and worktree pills MUST remain inline before the commit summary. When enabled, those pills MUST render in a dedicated left column ahead of Graph without duplicating in Commit message, truncating cleanly with an ellipsis at rest and expanding to their full width on hover or focus-within.

#### Scenario: Enabling Branch / Tag moves pills into the left column
- **WHEN** the user enables the Branch / Tag column
- **THEN** branch, tag, detached HEAD, and worktree pills render in the leftmost Branch / Tag column, the Graph column shifts right of it, and Commit message renders only the commit summary

#### Scenario: Hovering a truncated pill in Branch / Tag reveals the full badge
- **WHEN** a branch or tag pill is wider than the Branch / Tag column and the user hovers over or focuses it
- **THEN** the pill expands above adjacent columns to show the full ref name without shifting layout

#### Scenario: Disabling Branch / Tag returns pills inline
- **WHEN** the user disables the Branch / Tag column
- **THEN** the dedicated Branch / Tag column is removed and branch, tag, detached HEAD, and worktree pills render inline before the commit summary again

### Requirement: Hiding the Graph column suppresses graph visuals while keeping all row types aligned

When the Graph column is disabled, the commit history MUST NOT render the lane canvas, graph resize handle, node hover card, or stash graph markers, and all row types (commit, WIP, stash, stash-context, and stash-fallback) MUST align cleanly across the remaining visible columns. When Commit message is hidden, WIP and stash rows MUST retain accessible names and show a compact row badge (or count-only badge in a narrow SHA-only column) instead of only placeholder dashes.

#### Scenario: Unchecking Graph hides canvas and markers without breaking row alignment
- **WHEN** the user unchecks the Graph column
- **THEN** the swimlane canvas, graph resize handle, node hover cards, and stash graph markers are hidden, and commit, WIP, and stash rows align under the remaining visible column headers

#### Scenario: Actionable WIP and stash rows stay labeled when Commit message is hidden
- **WHEN** the user hides Commit message so only Branch / Tag, Author, or SHA remains visible
- **THEN** WIP and stash rows retain their accessible names and display a compact badge in the first visible column (or a count-only badge for stash fallback in a SHA-only view)

### Requirement: At least one column must remain visible

The commit history MUST prevent the user from unchecking the last remaining visible column so the commit list can never become empty of columns.

#### Scenario: Attempting to uncheck the sole visible column
- **WHEN** only one column remains checked in the column checklist
- **THEN** that column's toggle is disabled and cannot be unchecked

### Requirement: Column preferences persist across sessions and can be reset in one click

Column visibility and user-resized column widths MUST persist across application restarts and repository switches. Reset to default MUST stay enabled whenever either column visibility or any saved column width differs from defaults, and clicking it MUST restore default visibility (`Graph`, `Commit message`, `Date / Time`) and default widths.

#### Scenario: Custom columns survive reload
- **WHEN** the user enables Author and SHA and restarts GitLane
- **THEN** Author and SHA remain visible with their saved widths

#### Scenario: Reset stays enabled when only a saved column width differs from defaults
- **WHEN** the user resizes Date and then restores the default three visible columns
- **THEN** Reset remains enabled until clicked, and clicking Reset restores the default Date width

#### Scenario: Reset to default restores the initial three-column layout
- **WHEN** the user clicks Reset to default while viewing customized columns
- **THEN** visibility resets to Graph, Commit message, and Date / Time, the sticky column header hides, and inline ref pills are restored
