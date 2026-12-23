## ADDED Requirements

### Requirement: Single-file diffs open on the first change

Opening a single-file text diff or changing its display mode MUST center the first changed block without moving keyboard focus. Background refreshes of the same selection MUST preserve the user's scroll position.

#### Scenario: Opening a single-file text diff or switching context mode centers the first change
- **WHEN** the user opens a single-file text diff (working-tree, commit, range, selection, Compare, File History, or Include review) in `Full file` mode or toggles `Changes ↔ Full file` (or changes whitespace mode, or chooses `Show full diff`) on a file whose first change is below the initial viewport
- **THEN** the diff viewport scrolls to center the first changed block immediately without moving keyboard focus
- **AND** the difference-navigation counter (where shown) initializes at `1 / N` so the first "Next difference" action advances to the second changed block

#### Scenario: Background refresh of the same diff preserves the user's scroll position
- **WHEN** a single-file text diff is open, the user has scrolled elsewhere in the file, and a background watcher refresh updates the diff in place (even if external edits shift line numbers above the first change)
- **THEN** the diff viewport does not jump back to the first change

#### Scenario: Background refresh removes the current change
- **WHEN** the user is on the last of several changes and a background refresh leaves fewer changes in the same diff
- **THEN** the difference-navigation position (where shown) becomes the last remaining change and the viewport does not move

#### Scenario: Include review steps through changes that have no include checkboxes
- **WHEN** the user presses "Next difference" after opening a file with several changes in Include review while whitespace is ignored, or on a renamed or copied file
- **THEN** the viewport moves to that file's second change, and only moves to the next file after its last change

#### Scenario: Cross-file backward navigation in Include review still lands on the last difference
- **WHEN** the user steps backward across files into an adjacent file in Include review
- **THEN** the viewport lands on that file's last difference rather than being overridden by first-change landing
