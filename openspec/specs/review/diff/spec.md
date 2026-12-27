## Purpose

Lets someone inspecting a merge commit see the files that came from either parent, so merging mainline into a feature does not look like a hundred-file change set.

## Requirements

### Requirement: Merge commit inspector can diff against any parent

When the user selects a merge commit that is not a stash, GitLane MUST show every parent in the inspector and MUST let the user choose which parent the changed-file list and per-file diffs are against. The default MUST be the first parent (same list as today’s first-parent `git show`). Choosing another parent MUST replace that list with the two-tree diff of that parent to the merge commit. Cancelling or switching back to the first parent MUST restore the first-parent list. A single-parent commit MUST keep showing only that parent and MUST NOT show a parent picker.

#### Scenario: First parent remains the default on a merge into develop
- **WHEN** the user selects a merge commit whose first parent is `develop` and whose second parent is a feature tip
- **THEN** the changed-file list is the diff against `develop` (the feature’s files), matching the first-parent view

#### Scenario: Merging develop into a feature exposes the other parent
- **WHEN** the user selects a merge commit whose first parent is the feature tip and whose second parent is the mainline branch (for example a `Merge branch 'develop' into my-feature` commit)
- **THEN** the default file list is the first-parent diff (mainline files brought into the feature) and the inspector also offers the second parent
- **AND** choosing the second parent shows the feature-scoped file list (the same paths as `git diff develop...HEAD` / vs that second parent)

#### Scenario: Parent control names the sides
- **WHEN** the user inspects a two-parent merge and a known ref points at a parent
- **THEN** that parent’s control includes the short sha and the ref name (for example `develop`), not only an unlabeled “parent”

#### Scenario: Ordinary commits are unchanged
- **WHEN** the user selects a commit with one parent
- **THEN** the file list remains the diff against that parent and no parent switcher appears

#### Scenario: Stash commits skip the merge-parent picker
- **WHEN** the user selects a stash commit
- **THEN** the file list remains the stash snapshot (tracked, index-only, and untracked) and the merge-parent picker is not shown

### Requirement: Multi-commit merged diff follows ancestry order

When the Merged view of several selected commits is shown, GitLane MUST compose the merged diff in ancestry order, oldest first, regardless of selection order, count, or committer timestamps. A file MUST be reported as changed by unselected in-between commits only when an unselected commit actually edited it between two selected commits.

#### Scenario: Contiguous run of several commits touching one file
- **GIVEN** a linear branch where five consecutive commits each edit the same file and no other commit touches it in that span
- **WHEN** the user selects all five commits
- **THEN** the file's merged diff is shown, equal to the diff from the file before the oldest selected commit to the file at the newest one
- **AND** no "changed in commits between the ones you selected" message appears

#### Scenario: Selection order does not matter
- **WHEN** the same contiguous commits are selected newest-first, oldest-first, or in any other order
- **THEN** the merged file list and every per-file diff are identical

#### Scenario: Identical commit timestamps
- **GIVEN** consecutive selected commits that share the same committer timestamp (for example, created in one rebase)
- **WHEN** the user selects them
- **THEN** the merged diff still follows parent-before-child order

#### Scenario: Genuine gap is still detected
- **GIVEN** selected commits A and C both edit a file and an unselected commit B between them also edits it
- **WHEN** the user selects A and C and switches to Merged
- **THEN** the merged diff excludes B's edit, or explains that it cannot be shown when the selected edits cannot be separated from B's

### Requirement: Working-tree blame attributes each line to the commit that last changed it

Blame of a file's working-tree version SHALL attribute every unchanged line to the commit
that last changed it, and SHALL mark added or edited lines as uncommitted, whatever lines
were inserted or removed above them.

#### Scenario: Line inserted at the top of a file
- **WHEN** the user inserts one line at the top of a committed file and opens its blame without a revision
- **THEN** the new line is marked uncommitted and every line below keeps its own commit and author

### Requirement: A failed stacked-review file list is shown as an error

When the stacked review cannot read its file list, it SHALL show the error with a Retry
action, like the compare and file-history views, and never "No changes."

#### Scenario: Commit file list read fails
- **WHEN** the file list read for a stacked review of a commit fails
- **THEN** the review shows the error and a Retry button, and Retry reloads the list

### Requirement: The compare view pairs a renamed file with its source

When a file was renamed between the two sides of a comparison, the single-file diff in the compare view SHALL show the change against the rename source, matching the file list's counts. It MUST NOT show the file as entirely added.

#### Scenario: Pure rename between two refs
- **WHEN** the user compares two refs where `a.txt` was moved to `b.txt` without edits and opens `b.txt`
- **THEN** the diff shows a rename with no added or removed lines

#### Scenario: Rename with edits
- **WHEN** the moved file also changed three lines
- **THEN** the diff shows only those three changed lines against the old blob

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

### Requirement: Working-tree diffs can be edited inline on the right side of a split diff

When the user clicks `Edit` on an editable local working-tree diff (unstaged or Include view), GitLane MUST enter an inline split-diff editing mode without leaving the diff view. The left pane MUST display the read-only baseline, the right pane MUST allow editing the full working-tree file with live diff highlighting, and saving (`⌘S` / `Ctrl+S` or the Save button) MUST write atomically and refresh the diff.

#### Scenario: Clicking Edit in an unstaged or Include diff opens inline split-diff editing
- **WHEN** the user clicks `Edit` on a local, editable working-tree text file in the diff view (even from Unified or Changes mode)
- **THEN** the diff view switches in-place to a full split diff with the baseline read-only on the left, the working-tree buffer editable on the right, and `Revert`, `Save`, and `Done` controls in the header

#### Scenario: Partially staged and new files
- **WHEN** a file has both staged and unstaged edits
- **THEN** unstaged editing compares against the index and Include compares against HEAD, with an empty baseline for a new path absent from the respective source
- **AND** saving preserves the index

#### Scenario: Typing updates diff highlights live and Save persists to disk
- **WHEN** the user edits text on the right pane of the inline diff editor and presses `⌘S` / `Ctrl+S` (or clicks `Save`)
- **THEN** the diff alignment and highlights update as the user types, the unsaved indicator clears upon save, and the saved working-tree file is reflected in the refreshed diff

#### Scenario: Done restores the prior diff view layout
- **WHEN** the user clicks `Done` with no unsaved changes
- **THEN** inline editing closes and the diff returns to the layout active before editing started

### Requirement: Inline diff editing enforces dirty-draft and staging guards

While the inline diff editor has unsaved changes, hunk/line staging and Include checkboxes MUST be disabled so patches are never applied against unsaved text, and any navigation away (clicking `Done`, `Graph`, `Esc`, switching files/tabs/worktrees, or quitting) MUST prompt for confirmation before discarding the draft. Non-working-tree diffs (staged-only, commit, range, compare) MUST keep the existing handoff to the standalone file editor instead of editing inline.

#### Scenario: Staging controls are disabled while unsaved edits exist
- **WHEN** the inline diff editor has unsaved changes
- **THEN** hunk staging, line staging, and Include checkboxes cannot be triggered until the user saves or reverts

#### Scenario: Leaving with unsaved inline edits prompts before discarding
- **WHEN** the inline diff editor has unsaved changes and the user presses `Esc`, clicks `Done`, selects another file, or switches tabs
- **THEN** a discard confirmation appears and declining keeps the inline editor and draft intact

#### Scenario: Staged-only and commit diffs keep the standalone editor handoff
- **WHEN** the user clicks `Edit` on a staged-only diff or a committed file diff
- **THEN** GitLane opens the current working-tree file in the standalone file editor rather than editing the immutable or index side inline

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

### Requirement: Diff toolbar controls stay single-line and legible at every pane width

Toolbar buttons and segmented controls in diff and inspection headers MUST keep their labels on a single line without vertical wrapping or overlapping text at any pane width, including in CJK locales. Long file names and directory paths in the diff header MUST truncate with an ellipsis rather than compressing or clipping toolbar controls.

#### Scenario: Narrow diff pane in Chinese locale does not wrap button labels
- **GIVEN** the interface language is Chinese (`zh-CN`) and a text diff is open in a narrow center pane (for example with the left branch sidebar pinned)
- **WHEN** the diff header renders its toolbar controls
- **THEN** every visible button and segmented control renders its label on a single line without wrapping or vertical text overlap

#### Scenario: Long file name truncates instead of squeezing toolbar controls
- **GIVEN** a diff is open for a file with a long file name and deep directory path
- **WHEN** the diff header does not have enough width to display both the full path and the toolbar controls
- **THEN** the directory path and file name truncate while toolbar controls remain intact and unclipped

### Requirement: Single-file diff header degrades controls progressively as width narrows

As the single-file diff header narrows, GitLane MUST preserve usability through ordered width tiers instead of squeezing or clipping controls: first compacting secondary metadata, shortcut hints, and icon-bearing action buttons (`Edit`, `Graph`) to icon-only with full tooltips, and then moving secondary view controls into an overflow (`…`) menu while keeping primary actions directly reachable.

#### Scenario: Medium width switches action buttons to icon-only with tooltips
- **GIVEN** a single-file diff is open and the header narrows into the compact width tier
- **WHEN** the header adjusts to the available width
- **THEN** the `Esc` shortcut hint and directory path are hidden, and icon-bearing action buttons (`Edit`, `Graph`) display as icon-only buttons that retain their full accessible names and hover tooltips

#### Scenario: Narrow width moves secondary view controls into an overflow menu
- **GIVEN** a single-file diff is open and the header narrows into the overflow width tier
- **WHEN** the header adjusts to the available width
- **THEN** the secondary view controls (whitespace filter, `Changes | Full file`, `Unified | Split`, and Markdown `Code | Preview` when applicable) are accessible inside a `…` overflow popover menu
- **AND** primary actions (`Edit`, `Graph`, or inline-edit `Revert`, `Save`, `Done`) remain directly accessible in the header without wrapping

#### Scenario: Overflow menu updates diff view settings and dismisses cleanly
- **GIVEN** the single-file diff header is in the overflow width tier and the user opens the `…` overflow menu
- **WHEN** the user changes the diff layout (`Unified` / `Split`), context mode (`Changes` / `Full file`), or whitespace filter inside the menu, or presses `Escape`
- **THEN** the selected diff setting takes effect immediately
- **AND** pressing `Escape` closes the overflow menu without navigating away from the diff view

#### Scenario: Widening the pane restores the full toolbar
- **GIVEN** the single-file diff header is in the compact or overflow tier
- **WHEN** the user widens the window or unpins the sidebar so full width is available again
- **THEN** all toolbar controls return inline with their full labels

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
