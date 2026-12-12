# Proposal: Commit Graph Date Time Display & Smooth Column Resize

**Jira:** None (GitHub issue #726, items 3 & 4)
**Process touched:** Frontend only (React, Zustand `ui` store, i18n formatting, CSS) — no Rust or IPC changes.
**Spec delta:** `openspec/specs/graph/columns/spec.md`

## Why

Two everyday friction points remain in the customizable commit graph introduced in #701/#703 and #710:
1. Same-day commits (e.g., rebase verification runs or back-to-back hotfixes) cannot be told apart at a glance because the Date / Time column only displays the calendar date, requiring hover on each row to see the hour and minute.
2. Dragging column resize handles (`GraphColumnHeader` and `ColumnHandle`) drops frames noticeably because every `mousemove` event writes synchronously to Zustand + `localStorage` persistence and forces a full re-render of every mounted history row (and canvas reallocation when resizing the graph column).

## What Changes

- **Optional time display in the Date / Time column:**
  - Add a persisted `graphDateShowTime` boolean preference (default `false`) in `src/store/ui/graphColumns.ts`, sanitized on hydration and restored by `resetGraphColumns`.
  - Add a nested `Show time` checkbox under `Date / Time` inside `GraphColumnsChecklist` (shared by both the toolbar Columns popover and the header right-click context menu), disabled while the Date / Time column is hidden.
  - Format commit and stash-context dates in `historyRowShared.ts` with locale-aware hour and minute (`HH:MM` / locale 12h/24h) when `graphDateShowTime` is enabled, keeping year-bearing formatting for non-current years.
  - Raise the Date / Time column maximum width limit and adjust its effective default width when time is shown so year + time strings fit without clipping.
- **Smooth rAF-throttled column resize drag:**
  - Extract a shared drag helper (`useColumnDrag`) used by both `HeaderResizeHandle` in `GraphColumnHeader` and `ColumnHandle` in `HistoryWorkspace`.
  - During pointer drag, throttle visual updates to `requestAnimationFrame` and drive column widths via CSS custom properties on the history surface (zero Zustand writes, zero `localStorage` writes, zero per-pixel row re-renders).
  - Commit the final clamped width once to `useUi` on `pointerup` (and cancel/revert on `Escape`), while keeping keyboard `Arrow` / `Shift+Arrow` stepping immediate.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `graph/columns`: Add persisted optional time display in the Date / Time column (toggleable in the column checklist and resettable to default) and specify non-janky preview-then-commit pointer drag resizing across all resizable graph columns.

## Non-goals

- Custom strftime/date-format string editors or timezone overrides (formatting continues to follow the active app locale and local OS timezone).
- Changing column ordering, drag-reordering columns, or adding new columns beyond the existing six.
- Modifying Rust graph layout computation (`src-tauri/src/git/graph.rs`) or adding Tauri IPC commands.
- Changing keyboard resize step sizes or shortcut bindings.

## Impact

- **Store & persistence:** `src/store/ui/graphColumns.ts`, `src/store/ui.ts` (persisted key + sanitizer).
- **Formatting & i18n:** `src/lib/i18n/format.ts`, `src/features/graph/historyRowShared.ts`, `src/lib/i18n/locales/*/graph.json`.
- **Graph UI:** `src/features/graph/columns/GraphColumnsChecklist.tsx`, `src/features/graph/columns/GraphColumnHeader.tsx`, `src/features/graph/columns/columnLayout.ts`, `src/features/graph/ColumnHandle.tsx`, `src/features/graph/HistoryWorkspace.tsx`, `src/features/graph/commit-row/CommitRow.tsx`, `src/features/graph/WipRow.tsx`, `src/features/graph/StashRows.tsx`, `src/features/graph/StashContextRows.tsx`.
- **Existing patterns to reuse:** `src/store/ui/graphColumns.ts` (slice + sanitizer + reset), `src/features/graph/columns/GraphColumnsChecklist.tsx` (shared popover/context-menu checklist), `src/lib/i18n/format.ts` (`getDateTimeFormatter` presets).
- **Secrets / Auth / IPC risk:** None. Strictly local UI preferences and client-side layout/formatting.
