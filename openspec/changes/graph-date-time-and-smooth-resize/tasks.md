# Tasks

## 1. Store & Date Formatting (`graphDateShowTime`)

- [x] 1.1 Add persisted `graphDateShowTime: boolean` (default `false`), `toggleGraphDateShowTime`, hydration sanitizer, `isDefaultGraphColumnPrefs` check, and `resetGraphColumns` handling in `src/store/ui/graphColumns.ts` and `src/store/ui.ts`; raise `GRAPH_COLUMN_WIDTH_LIMITS.date.max` to `220` and update unit tests in `src/store/ui/graphColumns.test.ts` to verify persistence, clamping, and reset.
- [x] 1.2 Extend `formatDate` in `src/features/graph/historyRowShared.ts` (reusing `reflogDateTime` / `dateTime` presets in `src/lib/i18n/format.ts`) to optionally include localized hour and minute when `showTime` is enabled, and verify same-year, prior-year, timezone-boundary, and invalid-timestamp cases in `src/features/graph/historyRowShared.test.ts`.
- [x] 1.3 Update `computeColumnLayout` in `src/features/graph/columns/columnLayout.ts` to widen the effective default Date width when `graphDateShowTime` is active and uncustomized, and cover the width behavior in `src/features/graph/columns/columnLayout.test.ts`.

## 2. Column Checklist & Row Rendering

- [x] 2.1 Add the nested `Show time` checkbox under `Date / Time` in `src/features/graph/columns/GraphColumnsChecklist.tsx` (disabled when Date is unchecked) plus localized labels across `src/lib/i18n/locales/*/graph.json`, and verify toggle/disabled/reset behavior in `src/features/graph/columns/GraphColumnsChecklist.test.tsx`.
- [x] 2.2 Pass `graphDateShowTime` into `CommitRow` (`src/features/graph/commit-row/CommitRow.tsx`) and `StashContextRow` (`src/features/graph/StashContextRows.tsx`) so Date cells render time when enabled, and verify in `src/features/graph/CommitRow.test.tsx` and `src/features/graph/StashRows.test.tsx`.

## 3. Smooth rAF Column Resize Drag

- [x] 3.1 Create `src/features/graph/columns/useColumnDrag.ts` implementing pointer-capture drag with `requestAnimationFrame`-throttled CSS variable preview (`--gl-col-*` / `--gl-min-surface-w`), single `onCommit` on `pointerup`, and cancel/revert on `Escape` or `pointercancel`; verify via unit tests that intermediate moves never invoke `onCommit`, `pointerup` invokes it once with the clamped width, and `Escape` cancels cleanly.
- [x] 3.2 Wire `useColumnDrag` into `HeaderResizeHandle` (`src/features/graph/columns/GraphColumnHeader.tsx`), `ColumnHandle` (`src/features/graph/ColumnHandle.tsx`), `HistoryWorkspace.tsx`, and the resizable row cells (`CommitRow`, `WipRow`, `StashRow`, `StashContextRow`) while keeping keyboard `Arrow` / `Shift+Arrow` stepping immediate; verify in `src/features/graph/columns/GraphColumnHeader.test.tsx` and `src/features/graph/HistoryWorkspace.test.tsx`.

## 4. Verification

- [x] 4.1 Run `bun check`, `bun run lint`, `bun run test`, `bun run sizes`, `bun run cycles`, and `bun run build` in `GitLane/` and verify all checks pass with zero new warnings or regressions (only the pre-existing `chunkSizeWarningLimit: 700` Vite warning on the ~1.5 MB main bundle remains).
