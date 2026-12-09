# Design

## Context

See `proposal.md` for motivation and scope.

- **Engine / IPC:** Frontend-only. No Rust, `libgit2`, `git` CLI, or IPC changes are needed — `CommitNode` (`src/lib/api/schemas/graph.ts`) already supplies `refs`, `lane`, `summary`, `authorName`, `authorEmail`, `timestamp`, and `shortId`. Graph layout stays in Rust (`src-tauri/src/git/graph.rs`); `GraphLayer.tsx` already accepts `branchOffset` (`style={{ left: branchOffset }}`, currently hardcoded to `0`).
- **Dependencies:** No new Tauri plugins or npm/bun packages required (`docs/tauri-plugin-decisions.md` unaffected).
- **Size-ceiling watch:** `src/features/graph/HistoryWorkspace.tsx` (367 lines) and `src/features/graph/HistorySearchBar.tsx` (270 lines) are both in the 201–400 look/split band. All new column logic, header rendering, and popover UI MUST live in a dedicated folder module (`src/features/graph/columns/`) so neither existing file approaches the 400-line ceiling.

## Goals / Non-Goals

**Goals:**
- Zero visual or vertical-height change in the default 3-column state (`Graph`, `Commit message`, `Date / Time`).
- Single source of truth for column definitions, visibility predicates, width clamps, and row cell geometry shared by the sticky header and every row kind (`CommitRow`, `WipRow`, `StashRow`, `StashContextRow`, `StashFallbackRow`).
- Clean horizontal scrolling when enabled columns exceed viewport width, with the sticky column header staying horizontally aligned with the virtualized rows.
- Multi-toggle UX (menu/popover stays open while checking/unchecking) plus full keyboard accessibility (Escape to dismiss, disabled last-column guard).

**Non-Goals:**
- Column drag-reordering or header-click sorting.
- Per-repository visibility overrides (visibility is global like `appearance.ts`; `graphWidthsByRepo` keeps its existing per-repo width behavior for the Graph lane).

## Decisions

### 1. Dedicated `graphColumns` slice in `useUi`
- **Choice:** Add `src/store/ui/graphColumns.ts` composed into `src/store/ui.ts` (following `src/store/ui/appearance.ts` and `src/store/ui/panels.ts`), persisting:
  - `graphColumns: Record<GraphColumnId, boolean>` (default: `{ branchTag: false, graph: true, message: true, author: false, date: true, sha: false }`)
  - `graphColumnWidths: { branchTag: number; author: number; date: number; sha: number }` (defaults: `branchTag: 140`, `author: 116`, `date: 76`, `sha: 72`, with sensible min/max clamps).
  - Actions: `toggleGraphColumn(id)` (no-op if it is the sole `true` column), `setGraphColumnWidth(id, width)`, `resetGraphColumns()`.
  - Sanitizer on rehydrate so corrupt/partial persisted state merges cleanly over defaults and always keeps at least one column visible.
- **Why:** Keeps `appearance.ts` and `panels.ts` cohesive (per `docs/architecture/frontend.md` cohesion watch-list) and reuses Zustand's existing `persist` wiring in `src/store/ui.ts`.
- **Alternative considered:** Adding fields directly to `appearance.ts` — rejected to avoid bloating `appearance.ts` with column-width clamps and column-set helpers.

### 2. Two entry points sharing one checklist component
- **Choice:**
  - **Toolbar button** in `HistorySearchBar.tsx`: a compact Columns icon button (matching the existing `h-7 w-7` search/repo-search/filter buttons, with **no** active/custom dot or badge — highlighted only while its popover is open) that opens a `GraphColumnsPopover` anchored below the button.
  - **Right-click context menu** via `MenuKind.GraphColumns` in `src/store/ui/menus.ts` and `GraphColumnsContextMenu.tsx` under `src/components/chrome/overlays/menus/` (rendered in `OverlayLayer` alongside `CommitContextMenu`, `WipContextMenu`, etc.). Attached to `onContextMenu` on both `HistorySearchBar` (for headerless default discovery) and `GraphColumnHeader` (when revealed).
  - Both surfaces render the same shared `GraphColumnsChecklist` body (`src/features/graph/columns/GraphColumnsChecklist.tsx`) so item order, labels, disabled last-column guard, multi-toggle behavior, and "Reset to default" stay 100% consistent.
- **Why:** Reuses GitLane's exclusive `OpenMenu` slot so right-clicking the header automatically dismisses any other open context menu and participates in `overlayOpen()` Escape handling.

### 3. Auto-revealed sticky header inside the scroll container
- **Choice:** Render `GraphColumnHeader` (`h-7` / `28px`, `sticky top-0 z-30`) inside the horizontal scroll surface (or synced with the scroll container's horizontal width) whenever `isCustomized(graphColumns)` is `true` (i.e. any column differs from the default `{ branchTag: false, graph: true, message: true, author: false, date: true, sha: false }`).
- **Why:** Placing the sticky header inside the scroll surface guarantees horizontal alignment when wide column combinations trigger horizontal scroll, while keeping `sticky top-0` pinned during vertical scroll. `GraphColumnHeader` renders as a sticky sibling immediately above the `relative` virtualized surface inside `scrollRef` (both sharing `minWidth: minSurfaceWidth`), and `scrollMargin` (`28px` when custom, `0` when default) is passed to `useVirtualizer` and subtracted from `item.start` and `viewportTop`/`viewportHeight` so keyboard navigation and `scrollToIndex` stay aligned with the visible viewport.
- **Alternative considered:** Putting `GraphColumnHeader` outside `scrollRef` — rejected because horizontal scrolling would desync column headers from row cells.

### 4. Shared column layout computation & `branchOffset` wiring
- **Choice:** Create a pure helper `src/features/graph/columns/columnLayout.ts` that takes `(visibility, widths, graphColW)` and returns:
  - `isCustom`: boolean (controls sticky header visibility)
  - `branchOffset`: `visibility.branchTag ? widths.branchTag : 0`
  - `effectiveGraphW`: `visibility.graph ? graphColW : 0`
  - `minSurfaceWidth`: sum of visible fixed widths + `240` (when `message` is visible) so rows never collapse into unreadable slivers.
- **Wiring into rows & canvas:**
  - `GraphLayer`: render only when `visibility.graph` is `true`, passing `branchOffset={layout.branchOffset}`.
  - `ColumnHandle`: render for `Graph` (at `left = branchOffset + graphColW`) when `visibility.graph` is `true`, and for `Branch / Tag` (at `left = widths.branchTag`) when `visibility.branchTag` is `true`. In `GraphColumnHeader`, also allow dragging the `Author` / `Date` / `SHA` dividers via header resize handles (left-edge when `Commit message` is visible, right-edge when `Commit message` is hidden so fixed-width columns grow from their right edge).
  - `NodeHoverCard`: render only when `visibility.graph && showCommitNodeIcons && !commit.stash`, passing `branchOffset` so its `left` is `branchOffset + graphLaneX(commit.lane)`.
  - `CommitRow`:
    - `branchTag` on → render `<RefCluster />` in a `shrink-0` left cell (`width: widths.branchTag`, `px-2`) that truncates long pills with an ellipsis at rest and expands to full width (`w-max`, `max-w-none`, subtle pill shadow lift) on hover/focus-within; omit from message cell.
    - `branchTag` off → render `<RefCluster />` inline inside the message cell (exact current behavior). Note: if *both* `branchTag` and `message` are off, refs are simply not shown.
    - `author` on → render `commit.authorName` in a truncated `shrink-0` cell (`width: widths.author`, title tooltip with `authorName <authorEmail>`).
    - `date` on → render `formatDate(commit.timestamp)` in a right-aligned monospace `shrink-0` cell (`width: widths.date`).
    - `sha` on → render `commit.shortId` in a right-aligned monospace `shrink-0` cell (`width: widths.sha`).
  - `WipRow`, `StashRow`, `StashContextRow`, `StashFallbackRow`: accept the same `columnLayout` prop so each renders matching spacers/cells (`—` for `Author`/`SHA`, existing label/date for `Date`, hidden `StashGraphMarker` when `Graph` is off), keep stable `aria-label` names, and show a compact row badge in the first visible cell (or count-only badge for `StashFallbackRow` in a narrow `SHA`-only column) when `Commit message` is hidden.

### 5. Size-ceiling & folder-module plan
- New folder module `src/features/graph/columns/`:
  - `columnLayout.ts` (pure types, defaults, `isDefaultColumns`, `computeColumnLayout`)
  - `GraphColumnHeader.tsx` (sticky `28px` header + resize handles + right-click trigger)
  - `GraphColumnsChecklist.tsx` (shared checkbox list + last-column guard + Reset action)
  - `GraphColumnsPopover.tsx` (toolbar-anchored popover wrapping `GraphColumnsChecklist`)
  - `index.ts` (barrel)
- `HistoryWorkspace.tsx` stays well under 400 lines (~325 lines) by delegating header/layout math to `columns/` and extracting the virtual row dispatcher into `src/features/graph/HistoryRowItem.tsx`.

## Risks / Trade-offs

- **Sticky header inside `scrollRef` vs `scrollToIndex`:** `@tanstack/react-virtual`'s `scrollToIndex` (used by `useRevealScroll` and keyboard navigation) scrolls relative to `scrollRef`. With a `28px` sticky header above the virtual surface, scrolling *up* or *down* could misalign rows → **Mitigation:** pass `scrollMargin` and `scrollPaddingStart: isCustom ? HEADER_HEIGHT : 0` to `useVirtualizer` and subtract `scrollMargin` from `item.start` and `viewportTop`/`viewportHeight`.
- **Narrow `Branch / Tag` column clipping long or multiple refs:** Long branch names or commits with multiple refs can exceed the `140px` `Branch / Tag` rail → **Mitigation:** truncate cleanly with an ellipsis at rest, expand pills to their full width on hover/focus-within above adjacent columns, and let the user drag-resize the `Branch / Tag` divider (clamped `88–320px`).
- **Right-click on `HistorySearchBar` search input:** Right-clicking inside the `<input>` while quick search is open should keep the native text-edit context menu (Cut/Copy/Paste) → **Mitigation:** ignore `onContextMenu` when `e.target instanceof HTMLInputElement`.
