# Proposal

## Why

The Staging area has "Stage hunk" and "Discard hunk" buttons, but the Include view only has a small
checkbox and trash icon beside each difference. Someone looking for the hunk buttons there finds none.
Follow-up to issue #875.

## What Changes

- Each hunk header in the Include view gets the same "Discard hunk" and "Stage hunk" / "Unstage hunk"
  buttons as the Staging area. They act on every difference in the hunk at once.
- The controls beside each difference stay, for picking one difference out of a hunk.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `changes/commit`: adds staging, unstaging and discarding a whole hunk in the Include view.

## Impact

- Frontend only, plus one string in all seven locales. The buttons send several ranges through the
  existing `apply_line_range` and `revert_line_range` commands. No IPC, secret or auth change.
- Discarding destroys working-tree edits, so it keeps the confirmation and the backend's checks.

## Non-goals

- Hunk buttons in whole-file mode, which has no hunk headers.
- Hunk buttons for files Include can only stage as a whole, such as new or renamed files.
- Discarding only the unstaged part of a partly staged hunk.
