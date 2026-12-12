# Spec Delta

## ADDED Requirements

### Requirement: Local diff views support four whitespace-ignore modes

Local diff views (single-file review, stacked review, multi-file changes review, Include view, compare view, and file history) SHALL offer a whitespace selector with four modes: show all whitespace (default), ignore end-of-line whitespace (`--ignore-space-at-eol`), ignore whitespace amount changes (`-b`), and ignore all whitespace (`-w`). Forge-served pull request diffs SHALL NOT be altered by this setting.

#### Scenario: Ignore end-of-line whitespace hides trailing-space edits
- **GIVEN** a file diff where line 1 only adds trailing spaces and line 2 changes an identifier
- **WHEN** the user selects the ignore end-of-line whitespace mode
- **THEN** line 1 is no longer shown as a changed line
- **AND** line 2 still appears as modified

#### Scenario: Ignore whitespace amount changes hides indentation width edits
- **GIVEN** a file diff where a line changes from two leading spaces to four leading spaces without altering non-whitespace text
- **WHEN** the user selects the ignore whitespace amount changes mode
- **THEN** that line is no longer shown as changed

#### Scenario: Ignore all whitespace isolates non-whitespace edits
- **GIVEN** a commit that reformats indentation and spacing throughout a file while changing one statement
- **WHEN** the user selects the ignore all whitespace mode
- **THEN** only the hunk containing the changed statement is shown

#### Scenario: Pull request diffs remain unaffected
- **GIVEN** the user has selected an ignore-whitespace mode in a local diff view
- **WHEN** the user opens a pull request diff tab
- **THEN** the pull request diff continues showing the forge-provided patch unchanged

### Requirement: Whitespace-ignore preference persists globally

The selected whitespace-ignore mode SHALL apply across all local diff surfaces and SHALL persist across view switches, repository switches, and app restarts. An invalid or corrupted persisted value MUST fall back to showing all whitespace.

#### Scenario: Selection survives switching diff surfaces and restarting
- **WHEN** the user selects ignore all whitespace in a commit diff, opens the compare view, and later restarts GitLane
- **THEN** the compare view and subsequent diff views open with ignore all whitespace selected

#### Scenario: Corrupted persisted preference falls back safely
- **GIVEN** the stored preferences contain an unrecognized whitespace mode value
- **WHEN** GitLane restores user preferences on launch
- **THEN** the whitespace mode defaults to showing all whitespace without error

### Requirement: Changed-file lists stay unfiltered and whitespace-only files explain empty diffs

Changing the whitespace-ignore mode SHALL NOT remove files from changed-file lists in working-tree, commit, multi-commit selection, or compare views. When a modified text file produces no remaining hunks under an active ignore-whitespace mode, its diff view SHALL display an explicit notice stating that only whitespace changes were hidden.

#### Scenario: Whitespace-only file stays listed and shows hidden-whitespace notice
- **GIVEN** a commit modifies `a.ts` with indentation changes only
- **WHEN** the user enables ignore all whitespace and opens `a.ts`
- **THEN** `a.ts` remains visible in the changed-file list
- **AND** the diff pane shows a notice that whitespace-only changes are hidden instead of a generic empty-diff message

#### Scenario: Switching back to default restores full hunks
- **GIVEN** a whitespace-only file is showing the hidden-whitespace notice under ignore all whitespace
- **WHEN** the user switches the whitespace mode back to default
- **THEN** the file's whitespace hunks are rendered again

### Requirement: Switching whitespace mode refreshes visible diffs without stale results

When the user changes the whitespace-ignore mode, every currently visible local diff SHALL refetch under the new mode and replace any cached output from the prior mode. A slower response from a previous whitespace mode MUST NOT overwrite the result of a newer mode.

#### Scenario: Switching mode updates an open single-file diff
- **GIVEN** a working-tree, commit, compare, or file-history diff is open on screen
- **WHEN** the user changes the whitespace mode from the diff toolbar
- **THEN** the open diff refetches with the new mode and updates in place

#### Scenario: Switching mode updates expanded diffs in multi-file and stacked reviews
- **GIVEN** multiple files are expanded in the multi-file changes review or stacked commit review
- **WHEN** the user changes the whitespace mode
- **THEN** the expanded files refetch with the new mode and do not display cached diffs from the prior mode

#### Scenario: Late response from an earlier mode is discarded
- **GIVEN** a diff request for the default whitespace mode is still in flight when the user switches to ignore all whitespace
- **WHEN** the earlier request resolves after the newer request
- **THEN** the earlier result is ignored and the ignore-all-whitespace diff remains shown

## MODIFIED Requirements

### Requirement: Changed words are highlighted within modified lines

In the single-file review's split and unified diffs, each removed line paired with an added line SHALL highlight the words that differ between the two, on top of the line's own tint. When an ignore-whitespace mode is active, whitespace differences ignored by that mode SHALL NOT be highlighted as changed tokens. Lines with nothing in common, and lines too long to compare, SHALL keep the whole-line tint only.

#### Scenario: One word changed
- **WHEN** a line `line 2` is replaced by `line 2 changed`
- **THEN** the word `changed` is highlighted on the added line and nothing extra on the removed line

#### Scenario: A word replaced
- **WHEN** `return a + b` is replaced by `return a - b`
- **THEN** `+` is highlighted on the removed line and `-` on the added line

#### Scenario: Unrelated replacement
- **WHEN** a line is replaced by a line sharing no words with it
- **THEN** neither line shows word highlights

#### Scenario: Re-indented modified line under ignore all whitespace
- **GIVEN** ignore all whitespace is active
- **WHEN** `  return a + b` is replaced by `    return a - b`
- **THEN** `+` is highlighted on the removed line and `-` on the added line
- **AND** the changed leading indentation is not highlighted as a word change

#### Scenario: Trailing whitespace on a modified line under ignore EOL whitespace
- **GIVEN** ignore end-of-line whitespace is active
- **WHEN** `const x = 1;  ` is replaced by `const x = 2;`
- **THEN** `1` and `2` are highlighted while the removed trailing spaces are not highlighted
