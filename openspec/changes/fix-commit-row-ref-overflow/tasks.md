# Tasks

## 1. Pure Ref Partitioning & i18n

- [ ] 1.1 Add priority-based ref partitioning (`partitionClusterDisplay` or equivalent) in `src/features/graph/refCluster.ts` that keeps `DetachedHeadPill` + highest-priority items up to a configurable cap (`maxVisible`) and computes exact `overflowCount`, plus unit tests in `src/features/graph/refCluster.test.ts` verifying priority preservation and exact counts across branches, remotes, tags, and worktrees (`bunx vitest run src/features/graph/refCluster.test.ts`).
- [ ] 1.2 Add grouped popover section headings and overflow trigger labels (`Branches`, `Tags`, `Worktrees`, `All Refs`, `+N` accessible aria-label) to `src/lib/i18n/locales/{en,de,es,fr,ru,zh-CN}/graph.json` and verify typechecking with `bun check`.

## 2. Overflow Popover & Commit Row Bounds

- [ ] 2.1 Create `src/features/graph/commit-row/RefOverflowPopover.tsx` modeled on `NodeHoverCard.tsx` (portaled to `.gp-root ?? document.body`, viewport-clamped, bounded scroll height, grouped `Branches` / `Tags` / `Worktrees` sections reusing `DetachedHeadPill`, `CombinedRefPill`, `RefPill`, and `WorktreePill`, plus `Escape` and outside-click dismissal that preserves right-click context menu interactions), and update `src/features/graph/commit-row/RefCluster.tsx` to render the priority slice and clickable `+N` trigger; verify with component tests in `src/features/graph/CommitRow.test.tsx` (`bunx vitest run src/features/graph/CommitRow.test.tsx`).
- [ ] 2.2 Update `src/features/graph/commit-row/CommitRow.tsx` to add `overflow-hidden` on the inline message cell (`!visibility.branchTag`), remove `group-hover/branch:w-max` and `group-focus-within/branch:w-max` sibling-column expansion in `commit-branch-cell` (`visibility.branchTag`), and pass mode-appropriate `maxVisible` to `<RefCluster>`; add tests in `src/features/graph/CommitRow.test.tsx` covering 12+ tags + worktree overflow protection, dedicated column boundedness, popover interactions (checkout, drag, context menu), and `Escape`/outside-click dismissal (`bunx vitest run src/features/graph/CommitRow.test.tsx`).

## 3. Definition of Done & Verification

- [ ] 3.1 Run frontend verification gates (`bun check`, `bun run lint`, `bun run test`, `bun run build`, `bun run sizes`, and `bun run cycles`) and confirm all pass cleanly with zero file-size or import-cycle regressions.
