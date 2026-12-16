# Proposal

## Why

Commits carrying many refs (such as a release commit with 10+ semver tags and a detached worktree) overflow the commit row in both graph display modes (GitHub issue `#743`; no Jira `GL-xx` key):
1. When the `Branch / Tag` column is hidden, `CommitRow` renders `<RefCluster>` inside the message cell (`flex min-w-0 flex-1`) with no `overflow-hidden`, and every ref pill is `shrink-0`. Excess pills overflow underneath the `Date` column (`z-10`) and squeeze the commit summary off-screen.
2. When the `Branch / Tag` column is visible, `group-hover/branch:w-max` and `group-focus-within/branch:w-max` expand the ref strip unboundedly across sibling columns (`Graph`, `Commit`, `Author`, `Date`, `SHA`).

## What Changes

- **Process touched:** Frontend only (`src/features/graph/`). No Rust, Tauri IPC, or store schema changes.
- **Inline and column ref capping (Variant A):** Keep the highest-priority pills visible (`Detached HEAD`, current branch, then remaining local branches, remotes, tags, and detached worktrees per `buildClusterItems` order) up to a bounded visible cap, collapsing any remaining items into a clickable `+N` overflow pill.
- **Inline & column bounds protection:** Add `overflow-hidden` to the inline message cell in `CommitRow` so the commit summary always retains space and ref pills can never slide under `Date` / `SHA`; remove unbounded `group-hover/branch:w-max` / `group-focus-within/branch:w-max` sibling-column spill in the dedicated `Branch / Tag` column so both modes stay strictly inside their cell bounds.
- **Grouped `+N` overflow popover:** Clicking `+N` opens a portaled popover (modeled after `src/features/graph/commit-row/NodeHoverCard.tsx` for portal hosting and viewport clamping) listing all refs on the commit grouped into **Branches**, **Tags**, and **Worktrees**, preserving existing ref interactions (click to checkout / split combined pill, right-click context menu, drag-and-drop for branches/remotes), bounded scroll height for large ref sets, and `Escape` / outside-click dismissal.

## Capabilities

### New Capabilities
<!-- None — this modifies existing commit-row ref display behavior inside graph/columns. -->

### Modified Capabilities
- `graph/columns`: Update `Branch / Tag` column and inline commit-row ref display requirements so both modes bound ref pills within their cell, cap visible pills by priority with a clickable `+N` overflow popover, and stop expanding across sibling columns on hover or focus.

## Non-goals

- Changing Rust graph layout (`src-tauri/src/git/graph.rs`) or Tauri IPC commands.
- Adding or modifying ref filtering, tag deletion, or branch navigator (`BranchNavigator`) behavior.
- Rewriting `CombinedRefPill` local+remote collapsing logic beyond reusing it inside priority sorting and the overflow popover.

## Security, Secrets & IPC Risk

None. This change is purely frontend presentation and local UI state (`src/features/graph/commit-row/`). No IPC commands, credentials, tokens, or askpass paths are touched.

## Impact

- `GitLane/src/features/graph/commit-row/CommitRow.tsx` (message cell `overflow-hidden`, remove `w-max` sibling-column overflow in `commit-branch-cell`)
- `GitLane/src/features/graph/commit-row/RefCluster.tsx` & `GitLane/src/features/graph/refCluster.ts` (priority slicing, `+N` pill trigger, grouped overflow popover modeled on `NodeHoverCard.tsx`)
- `GitLane/src/features/graph/CommitRow.test.tsx` & `GitLane/src/features/graph/refCluster.test.ts`
