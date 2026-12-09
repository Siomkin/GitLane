# Design

## Context

See `proposal.md` for motivation and scope.

- **Engine:** None (frontend only; reads existing `CommitNode.timestamp` and `StashContextCommit.timestamp` Unix-second values already returned by `git/graph.rs`).
- **IPC layers:** None — no Tauri commands, Rust types, or `src/lib/api/` wrappers change.
- **Dependencies / Tauri plugins:** None added; uses existing `Intl.DateTimeFormat` presets in `src/lib/i18n/format.ts` (`shortMonthDay`, `mediumDate`, `dateTime`).
- **Zustand store:** Updates only the default width constant `DEFAULT_GRAPH_COLUMN_WIDTHS.date` in `src/store/ui/graphColumns.ts` (no new store, no new persisted keys, no folder-module split needed).
- **Size ceiling check:**
  - `src/features/graph/historyRowShared.ts` (11 lines) — well under ceiling.
  - `src/features/graph/commit-row/CommitRow.tsx` (197 lines) — under look band.
  - `src/features/graph/commit-row/NodeHoverCard.tsx` (175 lines) — under look band.
  - `src/store/ui/graphColumns.ts` (183 lines) — under look band.
  - `src/features/graph/StashRows.tsx` (349 lines) — already in the 201–400 look band; this change touches only ~3 lines in `StashContextRow` (adding `title` and `overflow-hidden`) and stays well below the 400-line ceiling, so no split is warranted for this change.

## Goals / Non-Goals

**Goals:**
- Reuse existing `src/lib/i18n/format.ts` presets (`shortMonthDay`, `mediumDate`, `dateTime`) so graph timestamps match `CommitInspector.tsx` and respect `"en"` and `"zh-CN"` locales.
- Keep `formatDate` deterministic and testable without relying solely on global clock mocking.
- Prevent horizontal overflow in custom column mode for year-bearing dates while preserving auto-sizing in the default headerless 3-column layout.

**Non-Goals:**
- Changing the `shortMonthDay` or `mediumDate` preset definitions in `src/lib/i18n/format.ts`.
- Migrating previously persisted user-customized `graphColumnWidths.date` values in `localStorage` (overflow clipping handles narrow saved widths cleanly without overriding a user's explicit width).
- Changing `GraphLayer.tsx` canvas painting or Rust graph layout.

## Decisions

### 1. Local-timezone year comparison inside `historyRowShared.ts`
- `formatDate(timestamp: number, now: Date = new Date()): string`:
  - Convert `ms = timestamp * 1000` and validate `Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS` (returning `"Invalid Date"` otherwise, preserving existing contract).
  - Compare `new Date(ms).getFullYear() === now.getFullYear()` in local time — matching `Intl.DateTimeFormat`'s default local timezone so Dec 31 / Jan 1 timestamps near UTC midnight never disagree with the displayed date.
  - Use `getDateTimeFormatter("shortMonthDay")` when same year and `getDateTimeFormatter("mediumDate")` otherwise.
- Add `formatFullDate(timestamp: number): string | undefined` in `historyRowShared.ts`:
  - Uses the same `MAX_DATE_MS` guard and `getDateTimeFormatter("dateTime").format(ms)`, returning `undefined` on invalid/out-of-range timestamps so callers can pass `title={formatFullDate(commit.timestamp)}` and conditionally render the timestamp row in `NodeHoverCard` without displaying `"Invalid Date"`.
- *Alternative considered:* Calling `formatUnixDate(commit.timestamp, "dateTime")` directly in components. Rejected because `formatUnixDate` treats `0` (Unix epoch `1970-01-01`) as falsy (`if (!unixSeconds) return ""`) and doesn't share the `MAX_DATE_MS` guard with `formatDate`. Keeping both helpers in `historyRowShared.ts` guarantees consistent boundary handling.

### 2. Default Date column width and overflow clipping in custom mode
- Increase `DEFAULT_GRAPH_COLUMN_WIDTHS.date` in `src/store/ui/graphColumns.ts` from `76` to `128` (keeping `GRAPH_COLUMN_WIDTH_LIMITS.date` at `{ min: 64, max: 160 }`).
  - Rationale: `"Dec 31, 2024"` and `"2024年12月31日"` at `font-mono text-xs` plus `pl-2 pr-4` (24px horizontal padding) measure up to ~118–124px across OS monospace/CJK fonts; `128px` fits both shipped locales cleanly without clipping while staying compact.
- Add `overflow-hidden` to the Date cell in `CommitRow.tsx` and `StashContextRow` (`StashRows.tsx`), wrapping the formatted text in `<span className="truncate">...</span>` so that if a user narrows the column below the formatted width (or has a previously persisted `76px` custom width), the text truncates cleanly instead of overflowing leftward into the Author/Message column.
- Default 3-column mode (`layout.isCustom === false`) continues to omit an explicit `width`, so rows auto-size naturally and right-align cleanly.

### 3. Timestamp placement in `NodeHoverCard`
- Pass `timestamp={commit.timestamp}` (or formatted string via `formatFullDate(commit.timestamp)`) to `HoverCard` in `NodeHoverCard.tsx`.
- Render the formatted full timestamp inside the author header block right below the email in muted `text-[11px] text-neutral-400` (matching the compact visual hierarchy of `CommitMeta` in `CommitInspector.tsx`), only when `formattedDate` is defined.
- `HoverCard`'s existing `useLayoutEffect` measures `cardRef.current?.offsetHeight` to clamp the card into the viewport; adding `formattedDate` to the effect dependency list ensures repositioning if the timestamp presence changes.

## Risks / Trade-offs

- **[Persisted custom `date: 76` width for existing users]** → Users who previously saved custom column widths will keep their saved `76px` until they resize or click Reset to default. Adding `overflow-hidden` + `truncate` ensures it degrades cleanly instead of overlapping neighboring columns, and Reset to default restores `128px`.
- **[Year rollover while app stays open past midnight on Dec 31]** → `CommitRow` is `React.memo`-wrapped, so already-mounted rows won't re-format until they re-render or scroll. Acceptable trade-off vs. running a global midnight timer.
- **[Existing tests asserting `DEFAULT_GRAPH_COLUMN_WIDTHS.date === 76` or exact formatted dates]** → Check and update any snapshot/literal assertions in `src/store/ui/graphColumns.test.ts`, `src/features/graph/historyRowShared.test.ts`, `src/features/graph/CommitRow.test.tsx`, `src/features/graph/StashRows.test.tsx`, and `src/features/graph/commit-row/NodeHoverCard.test.tsx`.
