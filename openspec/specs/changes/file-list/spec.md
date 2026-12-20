# changes/file-list Specification

## Purpose

Keeps the changed-files lists in the right-hand inspectors (Working Changes,
the selected commit, and a merged selection) complete and responsive, however
many files a change touches.

## Requirements

### Requirement: Large file lists stay responsive

The changed-files list SHALL keep scrolling, row selection, and re-rendering
responsive when a section holds thousands of files, in both Path and Tree view.
The list SHALL keep in the page only the rows near the visible area, not one
element per file.

#### Scenario: Thousands of untracked files

- **GIVEN** a working tree with 7,500 untracked files spread over thousands of directories
- **WHEN** the user opens the Working Changes inspector in Tree view and scrolls through the Unstaged section
- **THEN** the panel scrolls without visible stalls
- **AND** the page holds only the rows near the visible area, not 7,500 file rows

#### Scenario: Re-sync after an outside change

- **GIVEN** the inspector shows a section with thousands of files
- **WHEN** a change outside the app triggers a working-tree re-sync
- **THEN** the panel updates without freezing the window

### Requirement: Every file stays reachable

The changed-files list SHALL NOT cap or truncate its files. Every file and every
Tree-view folder SHALL stay reachable by scrolling. Section counts, the filter,
folder collapse, and the Stage/Unstage controls SHALL behave as they do for a
short list.

#### Scenario: Scroll to the last file

- **GIVEN** a section with thousands of files
- **WHEN** the user scrolls to the bottom of the inspector
- **THEN** the last file of the section is shown and can be selected

#### Scenario: Sections share one scroll

- **GIVEN** the Working Changes inspector shows both an Unstaged and a Staged section with many files each
- **WHEN** the user scrolls the inspector
- **THEN** the header, the Unstaged section and the Staged section scroll together as one page, as they do today

#### Scenario: Folder Stage action in a large tree

- **GIVEN** a Tree-view section with thousands of files
- **WHEN** the user stages a folder from its header
- **THEN** exactly the files under that folder are staged
- **AND** the folder action is still disabled, with its reason, when a file under it is guarded

### Requirement: Keyboard navigation reaches off-screen rows

Arrow-key navigation in the changed-files list SHALL move the selection to the
next or previous visible file and bring that row into view, even when the row
was outside the rendered area.

#### Scenario: Arrow down past the visible rows

- **GIVEN** a long list with the last visible row selected
- **WHEN** the user presses ↓
- **THEN** the next file is selected
- **AND** the list scrolls so that file's row is visible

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
