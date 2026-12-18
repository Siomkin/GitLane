# Spec Delta

## ADDED Requirements

### Requirement: Clicking the active changed file closes its diff view

When a single-file diff is open in the center pane, clicking that same active file row again in the right-hand changed-files list SHALL deselect the row, close the diff view, and return to the commit graph without re-fetching the diff. Keyboard focus SHALL remain in the file list, and pressing `Esc` SHALL continue to close the diff as before.

#### Scenario: Toggling a committed file diff closed
- **GIVEN** the user has selected a commit, a multi-commit merged selection, or a multi-commit range and opened a file's diff in the center pane
- **WHEN** the user clicks that same file row again in the changed-files list
- **THEN** the file row is no longer highlighted as active
- **AND** the diff view closes and returns to the commit graph without flashing or re-fetching the diff
- **AND** keyboard focus remains in the file list

#### Scenario: Toggling a working-tree file diff closed in Staging-area view
- **GIVEN** the user opened an unstaged or staged file's diff in the center pane
- **WHEN** the user clicks that same file row again in the same section (Unstaged or Staged)
- **THEN** the row is no longer highlighted as active
- **AND** the diff view closes and returns to the commit graph
- **AND** clicking that row a third time opens its diff again

#### Scenario: Partially staged file switches buckets instead of closing
- **GIVEN** a file appears in both the Unstaged and Staged sections in Staging-area view and its Unstaged diff is open in the center pane
- **WHEN** the user clicks that file's row in the Staged section
- **THEN** the diff switches to the Staged diff and does not close
- **AND** only the Staged row is highlighted as active

#### Scenario: Toggling a working-tree file diff closed in Include view
- **GIVEN** the Working Changes inspector is in Include view and a file's diff is open in the center pane
- **WHEN** the user clicks that same file row again
- **THEN** the row is no longer highlighted as active and the diff view closes back to the commit graph

#### Scenario: Clicking a working file from the graph opens its diff
- **GIVEN** the commit graph is shown in the center pane with the working-tree inspector open
- **WHEN** the user views the Working Changes list and clicks the first file row
- **THEN** no row is highlighted as open while the graph is visible
- **AND** clicking the row opens its diff in the center pane rather than closing anything

#### Scenario: Clicking a changed file while a standalone file or all-files view owns the center pane opens its diff
- **GIVEN** a file was previously selected, and the standalone file viewer or the working-tree all-files view currently owns the center pane
- **WHEN** the user clicks that file's row in the changed-files list
- **THEN** the row opens that file's single-file diff rather than toggling it closed

#### Scenario: Closing a diff keeps the Files tab context intact
- **GIVEN** a commit or the working tree is selected and a changed file's diff is open
- **WHEN** the user clicks that active changed file again to close the diff
- **THEN** the selected commit or working-tree context remains active so the Files tab continues to show the matching commit tree or worktree

#### Scenario: Closing a diff while its load is still in flight
- **GIVEN** the user clicked a changed file and its diff is still loading
- **WHEN** the user clicks that same file row again before the load finishes
- **THEN** the diff closes immediately and the late response does not re-open the diff

### Requirement: Toggle-closing a diff guards unsaved inline edits

When the open diff view holds an unsaved inline edit, clicking the active file row again MUST follow the same dirty-draft protection as other exits: ask for confirmation before discarding the draft, keep the editor open if declined, and refuse to close while a save is in flight.

#### Scenario: Unsaved inline diff edit prompts before closing
- **GIVEN** a working-tree file diff is in inline edit mode with unsaved changes
- **WHEN** the user clicks that active file row again in the Working Changes list
- **THEN** a discard confirmation dialog appears and the diff editor stays open until the user confirms
- **AND** declining keeps the editor open with the draft intact

#### Scenario: Clean inline diff edit closes immediately
- **GIVEN** a working-tree file diff is in inline edit mode with no unsaved changes
- **WHEN** the user clicks that active file row again in the Working Changes list
- **THEN** no confirmation appears and the diff view closes back to the commit graph

#### Scenario: Active save blocks toggle-close
- **GIVEN** an inline diff edit is currently saving to disk
- **WHEN** the user clicks that active file row again
- **THEN** the close is blocked with the still-saving notice and the editor stays open
