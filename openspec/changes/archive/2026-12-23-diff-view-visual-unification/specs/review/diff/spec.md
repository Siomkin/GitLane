## ADDED Requirements

### Requirement: Diff lines use the file's syntax colors

Text diffs (single-file unified and split, Include review, file history, Compare, stacked review, and pull request diffs) SHALL color code by the language detected from the file's path, including context lines revealed by expansion. Where a view highlights changed words, those highlights SHALL stay visible on top of the syntax colors. Files with an unrecognized extension SHALL still render with generic coloring.

#### Scenario: Syntax colors and changed words show together
- **WHEN** the user opens a single-file diff of `forecast.ts` with a modified line, in unified or split view
- **THEN** keywords, strings, numbers, and comments use TypeScript syntax colors
- **AND** the changed words on the removed and added lines remain highlighted

#### Scenario: Unknown extension
- **WHEN** the user opens a diff of `notes.custom`
- **THEN** the diff renders with generic coloring and no error

### Requirement: Hunk headers are neutral and Full file mode labels each change

Hunk headers SHALL use a neutral strip with the hunk range, the added and removed line counts, and, when staging is offered, an always-visible stage or unstage action. In `Full file` mode, where `@@` headers are hidden, each contiguous run of changed lines SHALL have a label row above it with its position and its added and removed counts.

#### Scenario: Hunk header in Changes mode
- **WHEN** the user views an unstaged text diff in `Changes` mode
- **THEN** each hunk header shows its range, its counts such as `+4 −3`, and a `Stage hunk` action without hovering

#### Scenario: Counts omit an empty side
- **WHEN** a hunk only adds two lines
- **THEN** its header shows `+2` and no removed count

#### Scenario: Labels in Full file mode
- **WHEN** the user views a file with three separate changes in `Full file` mode
- **THEN** the changes are labeled `Change 1 of 3`, `Change 2 of 3`, and `Change 3 of 3` with their counts, and no `@@` header is shown

### Requirement: The current difference is labeled in its header

In single-file diffs, the header of the block that difference navigation is on SHALL show its position as accent-colored text: `Hunk N of M` in `Changes` mode, `Change N of M` in `Full file` mode, and `Diff N of M` in Include review when the file has individually includable differences. The header strip SHALL stay neutral, so it is not mistaken for an added line. The label SHALL follow navigation, not scrolling.

#### Scenario: Opening a diff labels the first block
- **WHEN** the user opens a single-file diff with three hunks
- **THEN** the first hunk's header shows `Hunk 1 of 3`

#### Scenario: Stepping moves the label
- **WHEN** the user moves from the first hunk to the next difference
- **THEN** the second hunk's header shows `Hunk 2 of 3` and the first no longer shows a position

#### Scenario: Scrolling keeps the label
- **WHEN** the user scrolls the current hunk out of view and back
- **THEN** its header still shows its position

#### Scenario: Several differences in one hunk
- **WHEN** Include review is on the second of three differences and it shares a hunk with the first
- **THEN** that hunk's header shows `Diff 2 of 3`

### Requirement: Split diffs name both sides

Single-file split diffs SHALL show a heading row that names the old and new sides, each with a `−` or `+` badge, a title, an optional ref, and its removed or added line count. The names SHALL describe the diff on screen, whatever is selected in the graph. The heading MUST NOT use the conflict incoming color, and in Include review it SHALL stay aligned with the columns on both sides of the center gutter.

#### Scenario: Unstaged file
- **WHEN** the user opens an unstaged file in split view
- **THEN** the left side is named `Index` with its removed count and the right side `Working tree` with its added count

#### Scenario: Staged file while a commit is selected
- **GIVEN** a commit is selected in the graph
- **WHEN** the user opens a staged file in split view
- **THEN** the sides are named `HEAD` and `Staged`, not after the selected commit

#### Scenario: Merge commit compared with its second parent
- **WHEN** the user opens a file of a merge commit that is being compared with its second parent
- **THEN** the left side shows the second parent's short id and the right side the merge commit's

#### Scenario: Include review
- **WHEN** the user opens a file in Include review in split view
- **THEN** `HEAD` and `Working tree` sit above their own columns with the gutter between them

### Requirement: Single-file diffs show notices in one status footer

Notices about a single-file text diff (whitespace ignored, staging unavailable in `Full file` mode, file too long for `Full file`, file only includable as a whole, diff truncated) SHALL appear together in one footer below the diff, with none stacked above it. The footer SHALL offer at most one action, chosen in this order: load the full diff, show whitespace, switch to `Changes`. An action SHALL only be offered where it changes the diff on screen.

#### Scenario: Several notices, one footer
- **GIVEN** an unstaged diff ignores whitespace and is too long for `Full file`
- **WHEN** the diff renders
- **THEN** one footer states both notices and offers `Show whitespace`, and no notice bar appears above the diff

#### Scenario: Truncated diff that also ignores whitespace
- **WHEN** a truncated unstaged diff is shown while whitespace is ignored
- **THEN** one footer states both notices and offers `Show full diff`

#### Scenario: Full file mode on a working-tree file
- **WHEN** the user views an unstaged file in `Full file` mode
- **THEN** the footer states that staging is available in `Changes` mode and offers `Switch to Changes`

#### Scenario: Truncated diff in Include review
- **WHEN** Include review shows a truncated diff
- **THEN** the footer states that the diff is truncated and does not offer `Show full diff`

### Requirement: Single-file diff header shows the difference position

When the single-file diff header offers previous/next difference buttons, it SHALL show the current position and total beside them on the same line at the full and compact widths. At the overflow width the position SHALL be hidden and the buttons SHALL stay visible.

#### Scenario: Position at full and compact widths
- **GIVEN** a diff with three differences is open at the full or compact width
- **WHEN** the user moves to the second difference
- **THEN** the header shows `2 / 3` beside the difference buttons on a single line

#### Scenario: Position hidden at the overflow width
- **WHEN** the header narrows to the overflow width
- **THEN** `2 / 3` is hidden while the previous/next buttons and the `…` menu stay visible and unclipped
