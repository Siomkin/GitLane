# Proposal

## Why

With two commits selected, Range starts at the older commit's parent, so it also shows the older commit's own
change (issue #889). Users expect `git diff <older> <newer>`, which is what #692 asked for and what the
right-click "Compare with…" already shows.

## What Changes

- Range for two commits shows `git diff <older> <newer>`: the older commit is the baseline.
- For two neighbouring commits, Range shows only the newer one's change. Merged still shows both together.
- A range that starts at the first commit no longer includes that commit's files. This reverses part of #881.
- The commit list no longer holds the older commit when the newer one descends from it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `changes/inspector-panel`: where a two-commit range starts, and which commits its list holds.

## Impact

- Frontend: `rangeEndpoints` in `src/store/selection/range.ts`. The panel, its collapsed rail, file diffs,
  "Review all" and ⌘/Ctrl+Enter all read their endpoints from it.
- Rust: the range reads no longer need to accept Git's empty tree. No new command, IPC type, dependency,
  secret or auth change.

## Non-goals

- Removing the `Range | Merged` switch, which #889 suggests. Without it, no view would show the changes of two
  neighbouring commits together.
- Three or more commits, commits selected with uncommitted changes, and the "Compare N commits" and "Create
  patch" menu items, which keep including the oldest commit.
