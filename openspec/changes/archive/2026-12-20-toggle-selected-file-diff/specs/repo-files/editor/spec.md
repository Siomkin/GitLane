# Spec Delta

## ADDED Requirements

### Requirement: Clicking the active file in the Files tab closes the file viewer

When the standalone repository file viewer is active in the center pane, clicking the row for that same open file (matching both path and worktree/commit context) in the Files tab SHALL close the file viewer instead of re-reading it. If the editor holds unsaved changes, closing MUST ask for confirmation before discarding the draft and MUST block while a save is in flight.

#### Scenario: Toggling a read-only file viewer closed from the Files tab
- **GIVEN** a file from the worktree or a selected commit is open read-only in the center file viewer
- **WHEN** the user clicks that same active file row again in the Files tab
- **THEN** the file viewer closes without re-reading the file
- **AND** the row is no longer highlighted as active

#### Scenario: Same path in a different commit context switches instead of closing
- **GIVEN** a file is open from the worktree (or from commit A) in the file viewer
- **WHEN** the user selects commit B in the graph and clicks the same file path in commit B's Files tree
- **THEN** the file viewer opens that file at commit B rather than closing

#### Scenario: Toggling closed with unsaved editor changes asks for confirmation
- **GIVEN** the file editor holds unsaved changes
- **WHEN** the user clicks that active file's row again in the Files tab
- **THEN** a discard confirmation appears before the file viewer closes
- **AND** declining keeps the editor and its draft intact

#### Scenario: Active file row in the Files tab reflects only the standalone file viewer
- **GIVEN** a working-tree file is open in inline diff edit mode rather than the standalone file viewer
- **WHEN** the user switches the right panel to the Files tab
- **THEN** that file row is not highlighted as an open standalone file
- **AND** clicking it prompts if the inline edit is dirty and opens the standalone file viewer
