# Proposal

- **Issue / Jira:** GitHub [#701](https://github.com/Siomkin/GitLane/issues/701) (no Jira key)
- **Process touched:** Frontend only (`src/`); no Rust or IPC changes.
- **Spec path:** `openspec/specs/graph/columns/` (new capability)

## Why

GitLane's commit history currently renders a fixed three-column layout (Graph, Commit Message with inline ref pills, and Date). While clean for everyday browsing, scanning commits by author, copying short SHAs, or visually lining up branch/tag pointers on a dedicated rail requires clicking into each commit or hovering nodes one by one. Adding customizable column visibility lets power users turn on `Branch / Tag`, `Author`, and `SHA` (or hide `Graph` / `Date`) on demand while keeping the default 3-column experience completely unchanged.

## What Changes

- Add customizable visibility for six commit-history columns: **Branch / Tag**, **Graph**, **Commit message**, **Author**, **Date / Time**, and **SHA**.
- Keep the **default layout 100% headerless and visually identical** to today (`Graph`, `Commit message`, and `Date / Time` enabled; `Branch / Tag`, `Author`, and `SHA` disabled; refs rendered inline before the commit summary).
- Add a **Columns** icon button in `HistorySearchBar` (no active/custom indicator dot or badge — column visibility is a normal view preference, not an active filter) that opens a multi-toggle columns popover with a **Reset** action.
- Support **right-clicking** the header bar (`HistorySearchBar` when headerless, or the sticky column header when visible) to open the same column checklist menu with **Reset to default**.
- **Auto-reveal a compact `28px` sticky column header** whenever the user customizes columns away from the default 3-column preset, and collapse back to the headerless default when restored to default.
- When **Branch / Tag** is enabled, move `RefCluster` pills out of the commit message cell into a dedicated resizable left rail using `GraphLayer`'s existing `branchOffset` prop; when disabled, keep refs inline in the commit message cell.
- When **Graph** is disabled, skip painting `GraphLayer`, `ColumnHandle`, `NodeHoverCard`, and `StashGraphMarker`, and keep all row kinds (`CommitRow`, `WipRow`, `StashRow`, `StashContextRow`, `StashFallbackRow`) aligned across the active columns.
- Prevent unchecking the last remaining visible column so the commit list can never become blank.
- Persist column visibility and user-resized column widths in `useUi` across sessions.

## Capabilities

### New Capabilities
- `graph/columns`: Customizable commit-history columns — column visibility checklist (toolbar trigger and header right-click), headerless default with auto-revealed sticky column header when customized, inline vs dedicated Branch/Tag rail, Graph-hidden alignment, guard against hiding all columns, persistence, and one-click reset to default.

### Modified Capabilities
<!-- None: existing graph/layout requirements (Rust DAG lane assignment and detached HEAD inclusion) do not change. -->

## Non-goals

- Drag-to-reorder columns (fixed canonical order: `Branch / Tag`, `Graph`, `Commit message`, `Author`, `Date / Time`, `SHA`).
- Sorting the commit list by clicking column headers (the commit list remains in topological/DAG order from Rust).
- Configurable date/time format strings beyond GitLane's existing `formatDate` helper.
- Changing Rust `commit_graph` payloads, IPC schemas, or DAG layout computation.

## Security, Auth & IPC Risk

None. All column fields (`refs`, `lane`, `summary`, `authorName`, `timestamp`, `shortId`) already exist on `CommitNode`. Column visibility and widths are purely local UI view preferences persisted alongside `appearance` and `panels` in `useUi` — no secrets, credentials, provider tokens, or IPC commands are touched.

## Impact

- **Existing patterns to follow:**
  - Persisted view preferences & widths: `src/store/ui/appearance.ts`, `src/store/ui/panels.ts`, `src/store/ui.ts`
  - Exclusive context menu slot: `src/store/ui/menus.ts` and `src/components/chrome/overlays/menus/`
  - Column drag-resize handle: `src/features/graph/ColumnHandle.tsx`
- **Affected areas:** `src/store/ui/`, `src/features/graph/` (`HistoryWorkspace`, `HistorySearchBar`, `CommitRow`, `WipRow`, `StashRows`, `NodeHoverCard`, plus new column model/header/popover modules), `src/components/chrome/overlays/menus/`, and `graph` i18n locale bundles.
