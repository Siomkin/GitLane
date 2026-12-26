# Design

## Context

The Staging area's hunks belong to one side of the index, so one mode fits the whole diff. An Include
hunk is part of the HEAD-to-working-tree diff and can hold staged and unstaged differences together.

## Decisions

### D1. The caller supplies the buttons per hunk

`UnifiedDiff` and `SplitDiff` take an optional `hunkControls(hunkIndex)`, next to the existing `gutter`,
and the shared hunk header renders what it returns. `HunkActionApi` stays as it is: it matches patches
by hunk index and body, which would not find a HEAD-to-working-tree hunk in either index diff.

### D2. A partly staged hunk stages the rest

This matches ticking a partly ticked file. "Unstage hunk" appears once every difference is staged.

### D3. Discard needs a fully unstaged hunk

The backend refuses to discard next to staged content in this view, so the button is disabled with the
reason instead of failing after the confirmation. A fully staged hunk shows no discard, as in the
Staging area.

## Risks / Trade-offs

- [Two ways to stage in one view] → same words and place as the Staging area, and the header count and
  checkboxes update together.
