# Proposal

## Why

Issue #875: a user could not tell what the Include checkbox includes, and found staging and discard
hard to use. In the app, unticked boxes are invisible until hovered, both in the file list and beside
each difference, so the only visible control next to an unstaged difference is an unexplained "»" that
discards it. The view also says "included" where the commit bar says "staged", and a partly staged box
looks almost the same as a staged one.

## What Changes

- An unticked stage/include checkbox always shows an outline. This reverses the "invisible until hover"
  choice from `ghost-stage-checkboxes`.
- A staged box is a solid accent square with a white tick. A partly staged box keeps the soft tint with
  a dash, so the two states differ at a glance.
- The Include view shows one line under the view switch saying that ticked changes are staged and go
  into the next commit.
- Its tooltips and the diff header say "stage", "unstage" and "staged" instead of "include", "exclude"
  and "included".
- The "»" control becomes the trash icon used for the other discard actions, and is labelled as discard.
- A partly staged file in the Include list shows its line counts against HEAD, the same as its diff,
  instead of only its unstaged lines.
- File rows are more compact and one height in every flat file list, with no gap between them, so the
  hover and selected colours touch.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `changes/stage-controls`: how unticked, staged and partly staged boxes look.
- `changes/commit`: the Include view's explanation, wording and discard control.

## Impact

- Frontend, all seven locales, plus the wording of one Rust error message. `working_changes` gains an
  optional `headCounts` on partly staged files. No new command, store, secret or auth change.
- `TriStateCheckbox` is shared, so the new look also applies to the multi-file review and to the
  Staging area when it is grouped by tracked and untracked files.

## Non-goals

- Renaming the "Include" tab.
- New discard actions on file rows, hunks, folders or renamed files.
- Any change to what ticking or discarding does.
