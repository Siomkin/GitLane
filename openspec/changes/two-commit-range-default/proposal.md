# Proposal

## Why

Picking two commits on the graph usually means "compare these two points", but GitLane opens the Merged
view, which leaves out every commit between them (issue #881). The Merged / Range choice is also one
saved setting for every selection size, so a choice made for five commits changes what two commits open.

## What Changes

- Selecting exactly two commits opens **Range** by default. The switch reads `Range | Merged`, and the
  user's choice is remembered for later two-commit selections.
- Selecting three or more commits always opens **Merged**, with no switch, and never changes the
  remembered choice. **This removes Range for 3+ commits**, which v2.10.0 added. Range only reads the
  oldest and newest pick, so the other picks had no effect on it. On a graph with several lanes, a Shift
  selection that catches another branch's commit could also drop the oldest pick's own change.
- The Range inspector lists every commit in the range and marks those the user did not pick.
- A range that starts at the repository's first commit includes that commit's own change. Before, its files
  were missing, which matters more now that Range is the default.
- A range that failed to load is read again when the repository refreshes, as Merged already is.
- Everyone starts on the new default once after updating. The old default was saved for every user, so a
  saved "Merged" cannot be told apart from a deliberate choice.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `changes/inspector-panel`: adds which view a multi-commit selection opens, when the switch is offered
  and remembered, and the commit list in the Range inspector.
- `review/diff`: the merged-diff requirement now applies to the Merged view, because two selected commits
  no longer open it by default.

## Impact

- Frontend: selection routing, the saved UI settings, the two multi-commit inspectors, refresh, and one new
  string in all seven locales.
- Rust: the existing range reads (`compare_refs`, `compare_file_diff`, `diff_range`, `diff_range_file`,
  `diff_patch`) accept Git's empty tree as an endpoint. No new command, IPC type, dependency, secret or auth change.
- Copies existing patterns: the saved-default migration in `src/store/ui.ts` (`changesView`, v0 to v1) and
  the commit list in `src/features/changes/merged-selection/`.

## Non-goals

- Choosing the view from the key used (Shift or ⌘/Ctrl). Picking two distant commits needs ⌘/Ctrl, which
  is the case #881 reports.
- Changing what AI actions read. From the commit menu or its shortcut they use only the picked commits; from
  the review of a range they already use the whole range.
- Changing how Merged diffs are computed, or commits selected together with uncommitted changes.
- Highlighting the unpicked commits of a range on the graph.
