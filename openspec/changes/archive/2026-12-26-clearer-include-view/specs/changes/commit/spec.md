# changes/commit Delta

## ADDED Requirements

### Requirement: Include list counts match the diff

Each file in the Include list SHALL show the added and removed line counts of its HEAD-to-working-tree
diff, whether none, some or all of the file is staged.

#### Scenario: Two lines changed, one of them staged
- **WHEN** a file has two changed lines and only one is staged
- **THEN** its row reads +2 −2, the same as the header of its diff

#### Scenario: A staged line edited again
- **WHEN** one line is staged and then edited again
- **THEN** its row reads +1 −1

### Requirement: Include view says that ticking stages

While the Include view lists changes, it SHALL say that ticked changes are staged and go into the
next commit. Its checkbox labels, header count and disabled reasons SHALL use the same stage, unstage
and staged wording as the Staging-area view and the commit composer.

#### Scenario: Explanation in the Include view
- **WHEN** the user switches to the Include view with uncommitted changes
- **THEN** a line under the view switch says that ticked changes are staged and go into the next commit

#### Scenario: No explanation in the Staging-area view
- **WHEN** the Staging-area view is shown
- **THEN** that line is not shown

### Requirement: Unstaged differences can be discarded

The Include view SHALL offer a discard action, shown with the same icon as the other discard actions,
on each difference with no staged part. Discarding SHALL ask for confirmation, then restore that block
of the working-tree file to its index content and leave every other part of the file and the index
unchanged. The action SHALL NOT be offered on a fully or partly staged difference, and SHALL say why.

#### Scenario: Discard one unstaged difference
- **WHEN** a file has two unstaged differences and the user discards the first and confirms
- **THEN** the working-tree file loses only the first difference
- **AND** the second difference and the index are unchanged

#### Scenario: Discard unavailable on a staged difference
- **WHEN** the user hovers the discard control of a difference that is staged
- **THEN** the control is disabled and explains that the difference must be unstaged first

#### Scenario: The file changed after the diff was shown
- **WHEN** the working-tree file changed on disk after the diff was rendered and the user discards a difference
- **THEN** GitLane refuses, asks the user to refresh, and modifies nothing

## REMOVED Requirements

### Requirement: Excluded differences can be reverted

**Reason**: The action is now called discard, like the other discard actions.
**Migration**: Replaced by "Unstaged differences can be discarded". The behavior is unchanged.

## MODIFIED Requirements

### Requirement: Include view shows one diff against HEAD

In the Include view, the selected file's diff SHALL compare HEAD with the working tree, split into
differences: each contiguous block of added, removed, or changed lines. Each difference SHALL show
an include checkbox with its state from the index, and the header SHALL show the number of
differences and how many are staged.

#### Scenario: Two separate edits in one unstaged file
- **WHEN** the user edits lines 10 and 80 of a committed file and stages nothing
- **THEN** the diff shows two differences, both unchecked
- **AND** the header reads "2 differences, 0 staged"

#### Scenario: A file staged and then edited further
- **WHEN** a staged change sits at line 10 and an unstaged change at line 80 of the same file
- **THEN** the Include view shows one HEAD-to-working-tree diff with the line 10 difference checked and the line 80 difference unchecked

### Requirement: The Include diff can show the whole file

The Include diff SHALL offer a whole-file mode that shows every line of the file instead of
hunks with three lines of context, with no hunk headers. In that mode every difference SHALL keep
its include checkbox, discard action, navigation, and count. When the file is too large to show
whole, the diff SHALL fall back to hunks and say so.

#### Scenario: Whole file with three differences
- **WHEN** the user turns on whole-file mode for a 30-line file with three separate edits
- **THEN** all 30 lines are shown with no hunk headers
- **AND** the header still reads "3 differences, 0 staged" and each difference keeps its checkbox

#### Scenario: Include a difference in whole-file mode
- **WHEN** the user checks the second difference in whole-file mode
- **THEN** exactly that difference is staged, as in hunk mode

#### Scenario: File too large for whole-file mode
- **WHEN** whole-file mode is on for a file longer than the display limit
- **THEN** the diff shows hunks and explains that the file is too large to show whole
