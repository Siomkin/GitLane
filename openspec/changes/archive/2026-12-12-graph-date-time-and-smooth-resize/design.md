# Design: Commit Graph Date Time Display & Smooth Column Resize

## Context

See `proposal.md` for motivation. This is a frontend-only change (no Rust or IPC layer touched; graph layout remains in Rust `src-tauri/src/git/graph.rs`).

Currently:
- `src/store/ui/graphColumns.ts` persists `graphColumns` and `graphColumnWidths` inside `useUi` (`zustand/middleware` `persist` → synchronous `localStorage` serialization on every `set()`).
- `src/features/graph/historyRowShared.ts` formats `CommitRow` and `StashContextRow` dates via `formatDate()` (`shortMonthDay` / `mediumDate`) and tooltips via `formatFullDate()` (`dateTime`).
- Both `HeaderResizeHandle` (`src/features/graph/columns/GraphColumnHeader.tsx`) and `ColumnHandle` (`src/features/graph/ColumnHandle.tsx`) call `onResize` directly in `window`'s `mousemove` handler, triggering a Zustand write, `localStorage` write, new `columnLayout` object, and full virtualized row re-render on every mouse pixel.

## Goals / Non-Goals

**Goals:**
- Persist `graphDateShowTime` in `useUi`'s `graphColumns` slice with safe hydration sanitization and one-click reset.
- Keep `GraphColumnsChecklist` as the single UI for both the toolbar popover and header context menu.
- Eliminate store writes, `localStorage` serialization, and React row re-renders during pointer drag of any graph column handle.
- Preserve existing keyboard accessibility (`ArrowLeft` / `ArrowRight`, `Shift` coarse step) and touch/pointer reliability.

**Non-Goals:**
- Debouncing Zustand `persist` globally across unrelated UI slices.
- Changing Rust graph geometry or canvas drawing algorithms.
- Adding new dependencies (checked `docs/tauri-plugin-decisions.md` — zero new packages or plugins).

## Decisions

### 1. Date + Time formatting and column width
- **Decision:** Add `graphDateShowTime: boolean` (default `false`) to `GraphColumnsSlice` (`PERSISTED` + `sanitizeGraphDateShowTime` in `ui.ts` `merge` + `isDefaultGraphColumnPrefs` + `resetGraphColumns`). In `src/lib/i18n/format.ts`, reuse `reflogDateTime` (same year: month + day + hour + minute) and `dateTime` (other year: year + month + day + hour + minute), or format via a clean `formatDate(timestamp, { showTime }, now)` helper in `historyRowShared.ts`.
- **Width handling:** Raise `GRAPH_COLUMN_WIDTH_LIMITS.date.max` from `160` to `220`. When `graphDateShowTime` is `true` and the user has not customized `widths.date` away from `DEFAULT_GRAPH_COLUMN_WIDTHS.date` (`128`), compute an effective date width of `220` to fit prior-year timestamps with AM/PM in `computeColumnLayout` (or widen automatically in headerless default mode, which already uses intrinsic width when `!layout.isCustom`).
- **Alternative considered:** Separate `Time` column. Rejected because it doubles horizontal space, breaks the compact 6-column model, and splits related timestamp data across two cells.

### 2. Zero-re-render drag preview via CSS custom properties + rAF
- **Decision:** Extract a small `useColumnDrag` helper under `src/features/graph/columns/useColumnDrag.ts` shared by `HeaderResizeHandle` and `ColumnHandle`.
  - On `pointerdown`: capture pointer, record `startX`, `startWidth`, and `min`/`max` clamp bounds.
  - On `pointermove`: schedule at most one `requestAnimationFrame` callback per frame that sets a CSS custom property on the history scroll container (`--gl-col-branchTag`, `--gl-col-author`, `--gl-col-date`, `--gl-col-sha`, `--gl-col-graph`) plus an optional live guide/width indicator. Header cells and row cells read `width: var(--gl-col-<id>, <committedPx>px)`.
  - On `pointerup`: cancel any pending rAF, clear the CSS override property, and call `onCommit(finalClampedWidth)` once (`setGraphColumnWidth` or `setRepoGraphWidth`).
  - On `Escape` (or `pointercancel`): cancel rAF, clear the CSS override property, and do not commit.
- **Graph canvas special case:** When dragging the `graph` column width (`ColumnHandle` / `HeaderResizeHandle` for Graph), the `<canvas>` width also moves; updating `--gl-col-graph` moves the text columns and canvas box immediately, and committing on `pointerup` resizes and repaints the canvas backing store once (avoiding multi-MB canvas bitmap reallocations every frame).
- **Alternative considered:** React `useState` preview inside `HistoryWorkspace` throttled with rAF. Rejected because it still re-renders `HistoryWorkspace` and all ~30 mounted rows every frame; CSS variables let the browser's layout engine handle the preview with zero React work per frame.

### 3. Size-ceiling plan
- `HistoryWorkspace.tsx` (~328 lines) is in the 201–400 look band; keep drag logic out of it by placing `useColumnDrag.ts` under `src/features/graph/columns/`.
- `GraphColumnHeader.tsx` (199 lines) and `GraphColumnsChecklist.tsx` (116 lines) stay well under 250 lines.

## Risks / Trade-offs

- **Horizontal scroll `minSurfaceWidth` during drag** → During drag, `minSurfaceWidth` is computed from committed widths until `pointerup`; for widening beyond the viewport, also updating `--gl-min-surface-w` in the same rAF frame keeps header and rows locked in alignment.
- **Testing `pointermove` / `pointerup` in happy-dom** → Existing tests in `GraphColumnHeader.test.tsx` dispatch `mouseDown`/`mouseMove`/`mouseUp` (or pointer events). Keep pointer events cleanly testable (mocking `setPointerCapture` defensively when absent in happy-dom) and update tests to assert commit-on-release and Escape-to-cancel.
