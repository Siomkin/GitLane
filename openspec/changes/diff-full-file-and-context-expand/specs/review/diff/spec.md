## ADDED Requirements

### Requirement: Single-file diffs offer a persisted Changes / Full file toggle

Single-file text diff views (working-tree unstaged/staged, Include review, commit, range, selection, and compare) MUST provide a `Changes | Full file` toggle in the diff header, persisted across file switches and app restarts and defaulting to `Changes`. The toggle MUST be hidden for binary files and rendered Markdown previews.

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

### Requirement: Changes mode supports stepped context expansion without losing scroll position

In `Changes` mode, gaps of hidden unchanged lines between hunks or at the start and end of a file MUST expose context-expansion controls. Gaps of 40 lines or fewer MUST offer a single `Show all` action, while gaps larger than 40 lines MUST expand in bounded 20-line steps (`↓ Show 20` / `↑ Show 20`) anchored to the adjacent hunk.

#### Scenario: Small hidden gap expands in one click
- **WHEN** a diff in `Changes` mode has 40 or fewer hidden unchanged lines above a hunk and the user clicks `Show all`
- **THEN** all lines in that gap are revealed inline without switching the view to `Full file`

#### Scenario: Large hidden gap expands by 20 lines per click
- **WHEN** a diff in `Changes` mode has more than 40 hidden unchanged lines between two hunks and the user clicks `↓ Show 20` or `↑ Show 20`
- **THEN** only the 20 lines adjacent to the clicked direction are revealed and the remaining hidden count decreases by 20
