# Tasks

## 1. Pure Canvas Window & Detached-Worktree Helpers

- [ ] 1.1 Create `src/features/graph/graphCanvasWindow.ts` exporting `computeGraphCanvasWindow` to compute a stable bounded `{ top, height }` across top/middle/bottom scroll positions while covering `[firstItemStart, lastItemEnd]` and clamping within `surfaceHeight`, and add `src/features/graph/graphCanvasWindow.test.ts` covering top, mid-scroll, bottom-clamp, short-history, sticky-header `scrollMargin`, and density/viewport-resize cases; verify with `bunx vitest run src/features/graph/graphCanvasWindow.test.ts`.
- [ ] 1.2 Export `EMPTY_DETACHED_WORKTREES` and pure `buildDetachedWorktreesByOid(worktrees, summary, dirtyWorktrees)` from `src/features/graph/commit-row/useDetachedWorktrees.ts` (reused by `useDetachedWorktreesAt` to stay DRY), and add co-located unit tests in `src/features/graph/commit-row/useDetachedWorktrees.test.ts` verifying filtering of active/bare/prunable/branch worktrees and dirty flags; verify with `bunx vitest run src/features/graph/commit-row/useDetachedWorktrees.test.ts`.

## 2. Frame-Synchronized Swimlane Canvas (`GraphLayer`)

- [ ] 2.1 Switch the paint hook in `src/features/graph/GraphLayer.tsx` from `useEffect` to `useLayoutEffect` (keeping `GraphLayer.tsx` under the 400-line ceiling) so the canvas bitmap repaints before browser paint in the same commit as its `top` shift, and update/add a test in `src/features/graph/GraphLayer.test.tsx` confirming the canvas paints synchronously during commit without backing-store dimension writes when scrolling with a stable height; verify with `bunx vitest run src/features/graph/GraphLayer.test.tsx`.

## 3. Low-Overhead Commit Row Mounting (`commit-row/`)

- [ ] 3.1 Update `src/features/graph/commit-row/NodeHoverCard.tsx` to accept optional `identityColors` (falling back to `useUi` only when omitted) and verify `bunx vitest run src/features/graph/commit-row/NodeHoverCard.test.tsx` passes with coverage at or above baseline.
- [ ] 3.2 Update `src/features/graph/commit-row/RefCluster.tsx` to accept optional `detachedWorktrees` and `isDetachedHead` props (avoiding per-row `useRepo` subscriptions when provided by `HistoryWorkspace`) and verify `RefCluster` keeps 100% line coverage across `CommitRow.test.tsx` and `HistoryWorkspace.test.tsx`.
- [ ] 3.3 Update `src/features/graph/commit-row/CommitRow.tsx` to remove unused `useTranslation("graph")`, accept hoisted `showCommitNodeIcons`, `identityColors`, `isDetachedHead`, and `detachedWorktrees` props, omit `<RefCluster />` and the Branch / Tag cell's `mask-image` / `:has()` expansion classes when the commit has no refs/worktrees/detached HEAD, and add `[contain:layout_style_paint]` to the row container; add targeted assertions in `src/features/graph/CommitRow.test.tsx` covering bare vs. ref-bearing branch cells and containment, and verify with `bunx vitest run src/features/graph/CommitRow.test.tsx`.

## 4. Virtualizer Overscan, Stable Canvas Window & Hoisted Lookups (`HistoryWorkspace`)

- [ ] 4.1 Raise `HISTORY_OVERSCAN_ROWS` from `8` to `24` in `src/features/graph/HistoryWorkspace.tsx`, compute `canvasWindow` via `computeGraphCanvasWindow` (keeping `mountedWindowHeight` for `useAutoLoadHistory`), hoist `showCommitNodeIcons`, `identityColors`, `detachedHeadOid`, and memoized `detachedWorktreesByOid`, and thread them through `src/features/graph/HistoryRowItem.tsx` to `CommitRow` (keeping `HistoryWorkspace.tsx` under the 400-line ceiling).
- [ ] 4.2 Update `src/features/graph/HistoryWorkspace.test.tsx` virtualized-history assertions for the 24-row overscan window and verify that scrolling from row 0 through the middle and bottom of a 10,000-commit history keeps `canvas.style.height` identical with zero canvas backing-store resizes; verify with `bunx vitest run src/features/graph/HistoryWorkspace.test.tsx`.

## 5. Verification & Live macOS Check

- [ ] 5.1 Run full frontend verification gates from `GitLane/`: `bun check`, `bun run lint`, `bun run test:coverage`, `bun run coverage`, `bun run sizes`, `bun run cycles`, and `bun run build`, confirming every gate passes cleanly.
- [ ] 5.2 Launch the desktop app on macOS (`bun run tauri dev`) against a large-history repository and fast-scroll the commit graph up and down with a mouse wheel (testing both default columns and Branch / Tag visible, compact and comfortable density), verifying that neither swimlanes nor commit text flash white/blank and hover cards / expanded ref pills render without clipping.
