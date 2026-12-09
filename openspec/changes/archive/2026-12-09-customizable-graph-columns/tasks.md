# Tasks

## 1. Store State & Column Layout Model

- [x] 1.1 Create `src/features/graph/columns/columnLayout.ts` defining `GraphColumnId` (`branchTag`, `graph`, `message`, `author`, `date`, `sha`), default visibility (`graph`, `message`, `date`), default/clamped column widths, `isDefaultGraphColumns`, `canToggleGraphColumn` (last-column guard), and `computeColumnLayout`, with unit tests in `src/features/graph/columns/columnLayout.test.ts` verified via `bunx vitest run src/features/graph/columns/columnLayout.test.ts`.
- [x] 1.2 Add `src/store/ui/graphColumns.ts` slice (`graphColumns`, `graphColumnWidths`, `toggleGraphColumn`, `setGraphColumnWidth`, `resetGraphColumns`, and rehydrate sanitizer), compose and persist it in `src/store/ui.ts`, and add `MenuKind.GraphColumns` (`graphColumnsMenuOf`) in `src/store/ui/menus.ts`, with store persistence/sanitization unit tests verified via `bunx vitest run src/store/ui/graphColumns.test.ts`.
- [x] 1.3 Add localized column names, menu labels, tooltips, and reset copy to `src/lib/i18n/locales/en/graph.json` and `src/lib/i18n/locales/zh-CN/graph.json`, verifying locale key parity via `bunx vitest run src/lib/i18n/`.

## 2. Columns Checklist, Toolbar Trigger & Right-Click Context Menu

- [x] 2.1 Create `src/features/graph/columns/GraphColumnsChecklist.tsx` (shared multi-toggle checkbox list for all 6 columns with last-column disabled guard and Reset to default action) and `src/features/graph/columns/GraphColumnsPopover.tsx` (toolbar-anchored popover with click-outside and Escape dismissal), verified with component tests in `src/features/graph/columns/GraphColumnsChecklist.test.tsx`.
- [x] 2.2 Add a neutral Columns icon button (no customized dot/badge) and `onContextMenu` handler (ignoring `<input>` targets) to `src/features/graph/HistorySearchBar.tsx`, and update `src/features/graph/HistorySearchBar.test.tsx` to verify popover opening, right-click menu opening, and absence of any custom-state dot.
- [x] 2.3 Create `src/components/chrome/overlays/menus/GraphColumnsContextMenu.tsx` wrapping `GraphColumnsChecklist` in the exclusive `MenuKind.GraphColumns` overlay slot (keeping the menu open on checkbox toggle) and register it in `src/components/chrome/overlays/index.ts`, verified via `bunx vitest run src/components/chrome/overlays/contextMenus.test.tsx`.

## 3. Sticky Column Header & Row Alignment

- [x] 3.1 Create `src/features/graph/columns/GraphColumnHeader.tsx` (`28px` sticky column header rendered only when `isCustom` is true, with right-click context menu trigger and drag-resize handles for `Branch / Tag`, `Graph`, `Author`, `Date`, and `SHA`) and barrel `src/features/graph/columns/index.ts`, verified with component tests in `src/features/graph/columns/GraphColumnHeader.test.tsx`.
- [x] 3.2 Update `src/features/graph/commit-row/CommitRow.tsx` and `src/features/graph/commit-row/NodeHoverCard.tsx` to accept `columnLayout`, moving `RefCluster` into the dedicated left `Branch / Tag` cell when enabled (inline in Commit message when disabled), rendering `Author` and `SHA` cells when enabled, offsetting `NodeHoverCard` by `branchOffset`, and hiding `NodeHoverCard` when `Graph` is off; update `src/features/graph/CommitRow.test.tsx` and `src/features/graph/commit-row/NodeHoverCard.test.tsx` to verify all combinations.
- [x] 3.3 Update `src/features/graph/WipRow.tsx` and `src/features/graph/StashRows.tsx` (`StashRow`, `StashContextRow`, `StashFallbackRow`) to accept `columnLayout`, align cells across optional columns, and hide `StashGraphMarker` when `Graph` is disabled; update `src/features/graph/StashRows.test.tsx` to verify alignment and hidden-graph rendering.
- [x] 3.4 Wire `columnLayout`, auto-revealed `GraphColumnHeader`, `scrollPaddingStart`, conditional `GraphLayer` (with `branchOffset`), and `ColumnHandle` placement into `src/features/graph/HistoryWorkspace.tsx` (extracting a row-switch helper if needed to stay under the 400-line ceiling), and update `src/features/graph/HistoryWorkspace.test.tsx` to verify headerless default, auto-revealed header on customization, Branch/Tag offset, Graph-hidden mode, and Reset to default.

## 4. Verification & Quality Gates

- [x] 4.1 Run full frontend verification inside `GitLane/`: `bun check`, `bun run lint`, `bun run test`, `bun run build`, `bun run sizes`, and `bun run cycles`, confirming zero errors or ratchet regressions.
- [x] 4.2 Run `openspec validate customizable-graph-columns --strict --store gitlane` and confirm all spec and artifact checks pass.
