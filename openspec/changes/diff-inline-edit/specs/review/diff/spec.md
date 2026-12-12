## ADDED Requirements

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
