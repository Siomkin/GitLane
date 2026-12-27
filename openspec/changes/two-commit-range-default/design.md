# Design

## Context

See proposal.md for the motivation. Four facts shape the approach:

- Every reader that can show a range already goes through `commitDiffRoute` (`src/store/selection.ts`),
  which calls `rangeEndpoints` (`src/store/selection/range.ts`). It returns null when a selection cannot be
  a range, and the route then falls back to Merged. The switch is hidden by the same check.
- `selectionView` is saved for every user, chosen or not, because `persistedKeys` writes all its keys.
- `compare_refs` returns how many commits a range has (`ahead + behind`), not which ones.
- With three or more picks that are not on one line, `rangeEndpoints` falls back to timestamps and uses the
  oldest pick itself as the base. For `P → A → B → C` with X from another lane in between, picking A and C
  gives `P..C`, but Shift-selecting A to C gives `A..C`: A is highlighted, yet its change is missing.

```mermaid
flowchart TD
  S[Selection changes] --> W{Includes uncommitted<br/>changes?}
  W -- yes --> U[Up to the working tree<br/>unchanged]
  W -- no --> N{How many commits?}
  N -- 1 --> O[Single commit<br/>unchanged]
  N -- 2 --> P{Both on the<br/>loaded graph?}
  N -- 3+ --> M3[Merged, no switch<br/>saved choice untouched]
  P -- no --> M3
  P -- yes --> C{Saved choice}
  C -- "Range (default)" --> R[Range + full commit list]
  C -- Merged --> M2[Merged + switch]
```

## Goals / Non-Goals

**Goals:**
- One place decides when a selection can be a range, so the panel, rail, file diff and ⌘/Ctrl+Enter agree.
- No new state.

**Non-Goals:**
- A backend read for the commit list.
- Skipping the merged-diff load while Range is showing. It keeps the switch instant, as today.

## Decisions

**1. `rangeEndpoints` accepts exactly two picks.** It returns null for any other count, so the route and the
switch both follow with no extra check. With two picks it only has to ask whether either is an ancestor of
the other, so the child map and the oldest/newest search for larger picks are deleted. *Alternative:* a count
check in the route and another in the inspector. Rejected: two rules that can drift, and dead code left behind.

**2. Keep `selectionView` and migrate it, rather than add a second setting.** It now only applies to two
commits. The saved version goes from 2 to 3 and the migration drops the old value, as `migrateUiState` already
did for `changesView`. The default and the fallback for a corrupt value both become Range. *Alternative:* a new
key. Rejected: same result for users, but it renames every reader and leaves a dead key in saved settings.

**3. No temporary override for 3+ commits.** With no switch there is nothing to override. *Alternative:* keep
the switch on 3+ as #881 suggests. Rejected: it needs new state with resets in several places, and the
missing-change problem above would need its own fix.

**4. The commit list comes from the loaded graph.** `selectedCommitsInRange` in `rangeSelection.ts` already
works out which commits are on only one side. That set becomes its own helper, shared by the count and the
list. `mergedCommitRows` turns it into rows in graph order, and `SelectionCommitList` draws them, with an
optional set of picked ids to mark the rest. The mark is text, not only colour. When the graph holds fewer
commits than `compare_refs` counted, the existing "not shown" text gives the difference.

`RangeSelectionInspector` imports those two files directly, not through the `merged-selection` index: that
index leads back to `range-selection` and would create an import cycle.

**5. A range from the first commit starts at Git's empty tree.** A first commit has no parent, so
`rangeEndpoints` returned the commit itself as the base, which left its change out. It now returns the empty
tree's well-known id, in the repository's hash format (SHA-1 or SHA-256, by the length of the commit id). `git
diff` accepts that id, so the command an AI prompt names stays valid. libgit2 only knows the SHA-1 one, so
`tree_for` (`git/status/range.rs`), now shared by every range read, maps both to "no tree", which libgit2 diffs
as empty. `compare_refs` then counts the other side's whole history. *Alternative:* `<commit>^` as the base.
Rejected: Git refuses it for a first commit, so AI prompts would need their own rule.

**6. Refresh reads a failed range again.** The inspector loads a range only when its endpoints change, so an
error stayed. `retryFailedRange` runs beside the merged-diff reload and only for the range on screen.

Engine: existing libgit2 reads only. Stores: `useUi` for the setting; `useRepo` is unchanged. No touched
component is near the size ceiling, so no split is due.

## Risks / Trade-offs

- [Users who chose Merged on purpose lose that choice once] → One click restores it. The saved data cannot
  tell the two groups apart.
- [The panel changes from Range to Merged as a third commit is added] → Accepted. On a straight line the file
  list is the same; only the header changes.
- [Users lose Range on 3+ commits] → Picking just the two ends gives that range. Mention it in release notes.
- [Counting a range from the first commit walks the whole history] → The count between the first and newest
  commit already walked it.
- [AI actions from the commit menu or shortcut read only the picks while the panel shows more] → Exists today,
  and matches the menu's other actions, which also use the picks. The range review's AI button covers the range.

## Migration Plan

The migration runs when saved settings load. No rollback step is needed: an older version falls back to
Merged for a missing or unknown value.
