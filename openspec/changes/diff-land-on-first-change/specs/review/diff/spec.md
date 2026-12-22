## MODIFIED Requirements

### Requirement: Single-file diffs offer a persisted Changes / Full file toggle

Single-file text diff views MUST provide a persisted `Changes | Full file` toggle in the diff header (defaulting to `Changes`, hidden for binary files and rendered Markdown previews). Opening a single-file text diff or changing its display mode MUST center the first changed block without moving keyboard focus, while background refreshes of the same selection MUST preserve the user's scroll position.

#### Scenario: Switching to Full file shows the entire file with dimmed unchanged context
- **WHEN** the user selects `Full file` in the diff header of a text diff within the line limit
- **THEN** the diff renders every line of the file unfolded without `@@` hunk headers, with unchanged context lines visually dimmed relative to added and removed lines

#### Scenario: Whole-file preference persists across file switches and restarts
- **WHEN** the user enables `Full file`, opens another file, and restarts GitLane
- **THEN** `Full file` remains selected in the diff header

#### Scenario: Files exceeding the whole-file line cap fall back to Changes
- **WHEN** `Full file` is selected on a file whose full diff exceeds the 20,000-line cap
- **THEN** GitLane automatically renders 3-line hunks instead and displays a notice explaining that the file is too large for full-file diff view

#### Scenario: Binary files and Markdown preview hide the toggle
- **WHEN** the user views a binary diff or switches a Markdown file to Preview mode
- **THEN** the `Changes | Full file` toggle is not shown

#### Scenario: Opening a single-file text diff or switching context mode centers the first change
- **WHEN** the user opens a single-file text diff (working-tree, commit, range, selection, Compare, File History, or Include review) in `Full file` mode or toggles `Changes ↔ Full file` (or changes whitespace mode) on a file whose first change is below the initial viewport
- **THEN** the diff viewport scrolls to center the first changed block immediately without moving keyboard focus
- **AND** the difference-navigation counter (where shown) initializes at `1 / N` so the first "Next difference" action advances to the second changed block

#### Scenario: Background refresh of the same diff preserves the user's scroll position
- **WHEN** a single-file text diff is open, the user has scrolled elsewhere in the file, and a background watcher refresh updates the diff in place (even if external edits shift line numbers above the first change)
- **THEN** the diff viewport does not jump back to the first change

#### Scenario: Cross-file backward navigation in Include review still lands on the last difference
- **WHEN** the user steps backward across files into an adjacent file in Include review
- **THEN** the viewport lands on that file's last difference rather than being overridden by first-change landing
