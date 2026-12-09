# Tasks

## 1. Date formatting helpers

- [x] 1.1 Update `formatDate(timestamp, now = new Date())` in `src/features/graph/historyRowShared.ts` to select `shortMonthDay` when the timestamp is in `now.getFullYear()` (local timezone) and `mediumDate` otherwise, and add `formatFullDate(timestamp)` using the `dateTime` preset (returning `undefined` for out-of-range/non-finite timestamps); verify by running `bunx vitest run src/features/graph/historyRowShared.test.ts` after adding unit tests for current-year, previous-year, local-year-boundary, locale (`en` / `zh-CN`), and invalid-timestamp cases.

## 2. Graph row date cells and custom column width

- [x] 2.1 Update `DEFAULT_GRAPH_COLUMN_WIDTHS.date` from `76` to `128` in `src/store/ui/graphColumns.ts` (with `v1 → v2` migration for legacy `76px` defaults in `src/store/ui.ts`) and update any affected assertions in `src/store/ui/graphColumns.test.ts` and `src/store/ui.test.ts`; verify with `bunx vitest run src/store/ui/graphColumns.test.ts src/store/ui.test.ts`.
- [x] 2.2 Update the date cell in `src/features/graph/commit-row/CommitRow.tsx` and `StashContextRow` in `src/features/graph/StashRows.tsx` to attach `title={formatFullDate(commit.timestamp)}` and clip overflow cleanly (`overflow-hidden` + inner `<span className="truncate">`); add/update tests in `src/features/graph/CommitRow.test.tsx` and `src/features/graph/StashRows.test.tsx` covering the native `title` tooltip (valid and invalid timestamps) and year-aware formatting, and verify with `bunx vitest run src/features/graph/CommitRow.test.tsx src/features/graph/StashRows.test.tsx`.

## 3. Commit node hover card timestamp

- [x] 3.1 Render `formatFullDate(commit.timestamp)` in `src/features/graph/commit-row/NodeHoverCard.tsx` beneath the author email when defined (including it in the viewport-clamping `useLayoutEffect` dependencies), and add tests in `src/features/graph/commit-row/NodeHoverCard.test.tsx` verifying the formatted timestamp renders for valid commits and is omitted for invalid timestamps; verify with `bunx vitest run src/features/graph/commit-row/NodeHoverCard.test.tsx`.

## 4. Verification

- [x] 4.1 Run frontend definition-of-done checks in `GitLane/`: `bun check`, `bun run lint`, `bun run test`, `bun run build`, `bun run sizes`, and `bun run cycles`, confirming all pass with zero errors.
