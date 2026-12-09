# Proposal

- **Jira:** None (GitHub issue #706)
- **Process:** Frontend only (no Rust, IPC, or Tauri plugin changes)

## Why

The commit graph Date / Time column always renders a yearless compact format (`"Jun 22"` / `"6月22日"`), making commits from previous years visually indistinguishable from current-year commits when scanning multi-year repository history. Meanwhile, hovering a commit node only shows author identity and co-authors without any timestamp, forcing users to open the commit inspector just to verify when a commit was authored.

## What Changes

- Format commit and stash-context row dates by year in local time: keep compact `shortMonthDay` (`"Jun 22"` / `"6月22日"`) for timestamps in the current local year, and switch to year-bearing `mediumDate` (`"Jun 22, 2024"` / `"2024年6月22日"`) for timestamps in any other year.
- Add a native `title` tooltip showing the full localized date and time (`dateTime` preset) on commit and stash-context date cells (omitted for invalid timestamps).
- Display the full localized commit timestamp (`dateTime` preset) in the commit node hover card alongside the author details.
- Increase the default Date / Time column width in custom-column mode (`DEFAULT_GRAPH_COLUMN_WIDTHS.date`) so year-bearing dates fit without clipping or overflowing into adjacent columns, and clip overflow cleanly when the user narrows the Date column.

## Non-goals

- Adding user-configurable date format preferences (relative vs. absolute, ISO vs. localized, 12h vs. 24h) or timezone overrides.
- Changing `CommitNode.timestamp` serialization, Rust graph layout, or IPC commands.
- Rendering timestamps on `StashRow` or `StashFallbackRow` (which display static stash labels) or enabling `NodeHoverCard` for unknown automation bots (`identity.kind === "fallback"`) or when commit node icons are disabled.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `graph/columns`: Add year-aware Date / Time formatting, native full-timestamp tooltips on date cells, custom-mode Date column default width and overflow containment, and full commit timestamps in the node hover card.

## Impact

- **Affected frontend modules:**
  - `src/features/graph/historyRowShared.ts` (follow existing `getDateTimeFormatter` usage from `src/lib/i18n/format.ts`, reusing `shortMonthDay`, `mediumDate`, and `dateTime` as already used in `src/features/changes/CommitInspector.tsx`)
  - `src/features/graph/commit-row/CommitRow.tsx`
  - `src/features/graph/commit-row/NodeHoverCard.tsx`
  - `src/features/graph/StashRows.tsx` (`StashContextRow`)
  - `src/store/ui/graphColumns.ts` (`DEFAULT_GRAPH_COLUMN_WIDTHS.date`)
  - Unit/component tests for `historyRowShared`, `NodeHoverCard`, `CommitRow`, `StashRows`, and `graphColumns`
- **Secrets / Auth / IPC risk:** None. This change is purely frontend presentation over the existing `CommitNode.timestamp` and `StashContextCommit.timestamp` fields; no credentials, tokens, or IPC commands are touched.
