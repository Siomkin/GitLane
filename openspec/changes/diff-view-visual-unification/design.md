# Design

## Context

GitLane's diff views (`UnifiedDiff`, `SplitDiff`, `VirtualUnifiedDiffBody`, `UnifiedDiffBody`, `IncludeReview`, `ReviewWorkspace`, `ReviewHeader`) render diffs via `@tanstack/react-virtual` (`VirtualDiffList`). Because rows are virtualized and rendered as independent siblings, block-level treatments (like focused hunk borders and full-file run headers) must be expressed as row-level metadata rather than DOM wrappers around all lines of a hunk.

This is a **frontend-only** change:
- **Engine:** None (no `libgit2` reads, `git` CLI writes, or `forge::context()` changes).
- **IPC layers:** None — zero Tauri commands, Rust types, or `src/lib/api/` changes.
- **Zustand store:** None — active focus visibility and scroll-away dismissal are transient UI states owned locally inside the diff navigation / virtual-list hooks; existing `useUi` (`diffWhitespace`, `diffWholeFile`, `diffMode`) and `useRepo` selectors are read-only or call existing setters (e.g. `setDiffWhitespace(DiffWhitespace.None)` from the footer's `Show whitespace` button).
- **Dependencies:** Zero new npm/Cargo packages or Tauri plugins (`docs/tauri-plugin-decisions.md` unaffected).
- **Graph layout:** Unaffected (stays in Rust).

## Goals / Non-Goals

**Goals:**
- Bring the everyday diff view into visual parity with the #761 3-way merge design while strictly preserving GitLane's diff-only color roles (`src/lib/diffTones.ts` green/rose; `--theirs` stays conflict-only).
- Keep all touched React modules well below GitLane's 400-line ceiling (`bun run sizes`) by splitting cohesive visual sub-components at natural seams.
- Preserve virtualization performance, `GUTTER_WIDTH` (44px) Include controls, `ReviewHeader` single-line responsive invariants (#734), and companion #793 first-change landing compatibility.

**Non-Goals:**
- No 3-way merge columns, Result pane, bezier connectors, or `»`/`«` apply controls.
- No changes to `src/lib/diffTones.ts` numeric values or `--theirs` CSS variables.
- No custom syntax parser or external highlighting library (reuse `src/lib/highlight/`).

## Decisions

### 1. Language-aware syntax highlighting (`§1`)
- Add optional `lang?: Language` to `DiffLineText` (`src/features/review/DiffLineText.tsx`) and forward it to `Tokens` (defined in the same file, already memoizing `highlight(content, dark, lang)` on `[content, dark, lang]`).
- Thread `lang?: Language` through `UnifiedLine` (`DiffBody.tsx`) and `SplitLine` → `SplitHalf` (`SplitDiff.tsx`) into `DiffLineText`, including `row.kind === "expanded"` stepped-context rows in `UnifiedDiff`, `SplitDiff`, and `VirtualUnifiedDiffBody`.
- Compute `const lang = useMemo(() => languageForPath(path), [path])` once per file in `UnifiedDiff` (`file.path`), `SplitDiff` (`file.path`), `VirtualUnifiedDiffBody` (`file?.path ?? ""`), and `UnifiedDiffBody` (`file ?? ""`, which also covers multi-file `ReviewFileSection`). `IncludeReview` delegates to `UnifiedDiff` and `SplitDiff` so it inherits highlighting automatically.
- Update `PrDiffList` and `StackedReviewRow` (not `StackedReviewList`) to pass `languageForPath(row.file.path)` to `UnifiedLine` so multi-file views inherit syntax highlighting automatically.

### 2. Neutral `HunkCardHeader` + `Full file` per-run labels (`§2`)
- Replace violet classes (`bg-violet-500/[0.06]`, `text-violet-600`, `dark:text-violet-300`) in `HunkCardHeader` with neutral surface framing (`bg-black/[0.03] dark:bg-white/[0.04]`, `border-y border-black/5 dark:border-white/5`, `text-neutral-500 dark:text-neutral-400`), keeping the `h-9` (36px) row height so `UnifiedDiffBody`, `stackedReviewRows.ts`, and `prDiffRows.ts` height estimates remain exact. Place a compact change-count chip after the muted monospace `@@` text and make the right-aligned `Stage` / `Unstage` pill always visible (subtle border, matching `OutputHunk.tsx` and avoiding a blank trailing gap when unhovered).
- In `diffRows.ts`, add a pure helper `spliceFullFileRunHeaders` that scans contiguous non-`ctx` runs when `hideHunkHeaders` is true and inserts a lightweight `kind: "run-header"` row before each run carrying `{ runIndex, totalRuns, addCount, delCount, startLine, endLine, hunkIndex, firstLineIndex }`. Update `UnifiedDisplayRow` / `SplitDisplayRow` (`contextExpand.ts`) and `diffFocus.ts` (`findUnifiedFocusRow` / `findSplitFocusRow`) so a `Full file` focus target (`focus.lineIndex != null` with a preceding `run-header`) resolves to the `run-header` row, keeping the label badge and top accent border inside the viewport on tall runs.
- Render `run-header` rows via a shared `DiffRunHeader` component (`Change N of M · +a −d · lines X–Y`) across `UnifiedDiff`, `SplitDiff`, and `VirtualUnifiedDiffBody` (Compare and File History `DiffPane`). Context lines remain dimmed (`dimContext`).

### 3. Virtualizer-aware focused hunk / run framing + scroll-away clear (`§3`)
- Because `VirtualDiffList` renders flat sibling rows, compute the focused row index range `[startRow, endRow]` and per-row boundary flags (`focusBlock: "none" | "single" | "first" | "middle" | "last"`) purely in `diffRows.ts` across all three navigation shapes:
  1. **`Changes` hunk focus** (`hideHunkHeaders = false`, `focus.lineIndex == null`): frame from the hunk's `HunkCardHeader` through its last row, showing the active amber `Hunk N of M` badge in `HunkCardHeader`.
  2. **`IncludeReview` sub-hunk difference focus** (`hideHunkHeaders = false`, `focus.lineIndex != null`): because one Git hunk can contain multiple `Difference` blocks, frame only the contiguous non-`ctx` run (or `Difference` span) starting at `(focus.hunkIndex, focus.lineIndex)` rather than the entire hunk, displaying the active `Change N of M` badge using the difference ordinal/total passed from `IncludeReview`.
  3. **`Full file` run focus** (`hideHunkHeaders = true`, `focus.lineIndex != null`): frame from the matching `run-header` row through the last changed row of that run, showing the active amber `Change N of M` badge in `DiffRunHeader`.
- Apply focus-frame styling on an **outer row wrapper** outside `UnifiedLine` and `SplitLine` (so it never collides with the inline `borderLeft: 3px solid ...` add/del rails inside `UnifiedLine` and `SplitHalf`):
  - `"first"` / `"single"`: top `2px` inset `var(--accent)` box-shadow, top rounded corners, left/right dashed amber border (`border-amber-400/60`).
  - `"middle"`: left/right dashed amber border + subtle warm wash (`bg-amber-400/[0.03]`).
  - `"last"` / `"single"`: bottom `2px` inset `var(--accent)` box-shadow, bottom rounded corners, left/right dashed amber border.
  - When `UnifiedDiff` renders with `gutter` (`IncludeReview`), wrap the full row (including the `44px` gutter) so left/right borders stay flush with headers and `SplitDiff`.
- **Scroll-away clear inside `VirtualDiffList` without fighting programmatic scroll or overscan:** Own the programmatic-scroll guard and viewport-visibility check inside `VirtualDiffList.tsx` alongside `useVirtualScrollRequest` via optional `focusedRange?: { start: number; end: number } | null` and `onFocusScrolledOut?: () => void`. Mark a short programmatic-scroll guard whenever `useVirtualScrollRequest` calls `scrollToIndex`. On user-initiated scroll events outside that guard, check whether `[start, end]` is completely outside the **actual viewport bounds** (`scrollTop` .. `scrollTop + clientHeight` against `virtualizer.measurementsCache[start].start` / `measurementsCache[end].end`, or `virtualizer.range` — never `getVirtualItems()`, which includes `DIFF_OVERSCAN = 24` / ~528px each way). When out of view, call `onFocusScrolledOut` to clear the local `focusFrameVisible` flag in `UnifiedDiff`, `SplitDiff`, and `VirtualUnifiedDiffBody`; re-enable `focusFrameVisible` whenever `focusScrollKey(focus)` changes.

### 4. Framed split pane headers + `sideLabels` derivation (`§4`)
- Extract a dedicated `SplitPaneHeader.tsx` component modeling `SplitPane.tsx`'s `Pane` header:
  - Structured prop `sideLabels?: [SplitSideMeta, SplitSideMeta]` where `SplitSideMeta = { title: string; subtitle?: string; countLabel?: string }` (supporting backward-compatible tuple `[string, string]` normalization if any existing caller/test passes plain strings).
  - Left/old header: `rounded-lg border` with `DIFF_DEL_BG` surface, rose border tint, square `−` badge (`DIFF_DEL`), bold title, muted mono subtitle, right-aligned `−N lines` chip.
  - Right/new header: `rounded-lg border` with `DIFF_ADD_BG` surface, emerald border tint, square `+` badge (`DIFF_ADD`), bold title, muted mono subtitle, right-aligned `+N lines` chip.
  - When `gutter` is present (`IncludeReview`), insert a `44px` (`GUTTER_WIDTH`) spacer between the two pane headers so they align cleanly over their respective code columns.
- Extract `reviewSideLabels.ts` to derive `[oldSide, newSide]` in `ReviewWorkspace` across all five `CommitDiffRoute` arms (`src/store/selection.ts`), subscribing to `inspectParentIndex` and `summary?.headOid` in `ReviewWorkspace`:
  - `Working` (`unstaged`: `Index` vs `Working tree`; `staged`: `HEAD` + short `headOid` subtitle or unborn fallback vs `Staged (index)`).
  - `Commit`: inspected parent resolved via `inspectParentRangeFromGraph(graph, route.oid, inspectParentIndex)` (respecting merge-commit parent selection, with root-commit empty-tree fallback when `parents.length === 0`) vs `<commitSha>`.
  - `Range`: `<base>` vs `<head>`.
  - `Selection` (multi-commit merged diff): `Before selection` vs `N commits`.
  - `WorkingUnion`: `<base>` vs `Working tree`.
- Update `IncludeReview.tsx` to pass structured `SplitSideMeta` (`HEAD` with `subtitle: headOid?.slice(0, 7)` and `−N` chip vs `Working tree` with `+N` chip) rather than a flat concatenated string tuple.

### 5. `ReviewHeader` hunk counter + responsive degradation (`§5`)
- Add `differencePosition?: { current: number | null; total: number }` to `ReviewHeader` props and pass `{ current: hunkNav.index, total: navTargets.length }` from `ReviewWorkspace`.
- Forward `position={layout.tier !== REVIEW_HEADER_TIER.Overflow ? differencePosition : undefined}` to `DiffHunkNavButtons` so `2 / 3` renders inline in `Full` and `Compact` tiers and hides cleanly in `Overflow` without touching `ReviewHeaderOverflowMenu.tsx`.
- Add `shrink-0 whitespace-nowrap` to the `{current} / {total}` `<span>` in `DiffHunkNavButtons.tsx` so the counter never wraps across two lines at tight header widths (preserving #734 invariants).

### 6. Consolidated single status footer (`§6`)
- Extract `ReviewStatusFooter.tsx` to replace the stacked top `h-8` notice bars in `ReviewWorkspace.tsx` (`wholeFileTooLong`, `wholeFileStagingNotice`, `whitespaceIgnored`), `IncludeReview.tsx` (`tooLong`, `reason`), and `DiffPane.tsx` (`wholeFileTooLong`), and coordinate with bottom truncation notices (`FullDiffNotice` / `DiffTruncatedNotice`) so truncated diffs fold into the same single footer instead of stacking two amber footers above `HandToAgentBar`.
- Render a single bottom footer strip below the diff when one or more notices are active: amber info/warning icon chip, individual notice `<span>` items separated by `·` (preserving exact-text accessibility/test queries), and a contextual primary action button (`Show whitespace` resetting `diffWhitespace` to `DiffWhitespace.None`, `Show full diff` when truncated, or `Switch to Changes` when whole-file staging notice is active).

### 7. Size-ceiling & module split plan (`bun run sizes` <= 400 lines)
Several touched files are already in the 200–380 line watch band:
- `ReviewWorkspace.tsx` (379 lines) → extract `ReviewStatusFooter.tsx` and `reviewSideLabels.ts` so `ReviewWorkspace.tsx` drops below ~340 lines.
- `SplitDiff.tsx` (339 lines) → extract `SplitPaneHeader.tsx` (~80 lines) so `SplitDiff.tsx` stays ~320–345 lines.
- `DiffBody.tsx` (329 lines) → extract `HunkCardHeader.tsx` (hosting `HunkCardHeader` + `DiffRunHeader` + focus-row wrapper helpers) so `DiffBody.tsx` drops to ~270 lines.
- `diffRows.ts` (113 lines) → add pure full-file run-header splicing + focus-range boundary calculation (~75 lines; stays well under 200).
- `VirtualDiffList.tsx` (78 lines) → add viewport-range focus scroll-out detection (~35 lines; stays well under 200).
- Update `scripts/coverage-baseline.json` (via `bun run coverage:update`) if any extracted/moved file requires coverage baseline alignment, and add unit/UI tests for all new modules.

## Risks / Trade-offs

- **Virtualizer row height estimation:** `run-header` rows (24–26px) and focused borders (2px inset `box-shadow`) must not cause scroll-jump jitter in `VirtualDiffList`. Using `box-shadow` for the 2px top/bottom accent rule avoids changing row box height at all, keeping `VirtualDiffList` measurements rock-solid.
- **Interaction with #793 (`diff-land-on-first-change`):** Both changes touch `ReviewWorkspace`, `IncludeReview`, and `diff-hunk-nav`. By reading `focus` / `hunkNav.index` from existing props/hooks without altering `useHunkNavigation`'s landing contract, this change composes cleanly whether #793 lands before or after #794.
- **Existing tests asserting old markup:** `IncludeReview.test.tsx` (`"HEAD · 3059071"` combined label) will be updated for the split title/subtitle header, and rendering each footer notice in its own `<span>` keeps `ReviewWorkspace.test.tsx` notice assertions green.
- **i18n completeness:** New UI strings (run label, focused hunk/change badges, pane titles/subtitles, footer action) must be added across all 7 locale files (`en`, `de`, `es`, `fr`, `ja`, `ru`, `zh-CN`) in `review.json` so `catalogParity.test.ts` passes.
