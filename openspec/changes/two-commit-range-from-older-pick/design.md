# Design

## Context

`rangeEndpoints` returned the older pick's first parent as the base when the newer pick descends from it, and
Git's empty tree when the older pick is the first commit. Unrelated picks already compared directly. The
existing `compare_refs` read diffs whatever two trees it is given, so only the endpoints were wrong.

## Decisions

**1. The base is always the older pick.** One rule covers linear history, merges, first commits and separate
branches. Ancestry is still used to decide which pick is older. *Alternative:* keep the parent for neighbouring
commits only. Rejected: the same view would then mean two different things.

**2. The `Range | Merged` switch stays, with Range as the default.** The two views now answer different
questions even for neighbouring commits. The saved choice is kept, so no settings migration is needed.

**3. The empty-tree endpoint goes away.** Only a range from the first commit used it.

## Risks

- [Two neighbouring commits open on the newer one's change alone] → Merged is one click away and remembered.
