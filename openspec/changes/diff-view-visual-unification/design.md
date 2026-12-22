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
- Compute `const lang = useMemo(() => languageForPath(file.path), [file.path])` once per file in `UnifiedDiff`, `SplitDiff`, `VirtualUnifiedDiffBody`, `UnifiedDiffBody`, and `IncludeReview`.
- Thread `lang?: Language` through `UnifiedLine` and `SplitHalf` into `Tokens` (which already accepts `lang` and memoizes `highlight(content, dark, lang)` on `[content, dark, lang]`).
- Update `PrDiffList` and `StackedReviewList` to pass `lang` derived from each row's file path so multi-file views inherit syntax highlighting automatically.

### 2. Neutral `HunkCardHeader` + `Full file` per-run labels (`§2`)
- Replace violet classes (`bg-violet-500/[0.06]`, `text-violet-600`, `dark:text-violet-300`) in `HunkCardHeader` with neutral surface framing (`bg-black/[0.03] dark:bg-white/[0.04]`, `border-y border-black/5 dark:border-white/5`, `text-neutral-500 dark:text-neutral-400`), a compact change-count chip, and right-aligned `Stage` / `Unstage` pill.
- In `diffRows.ts`, add a pure helper `spliceFullFileRunHeaders` (or extend `flattenUnified` / `flattenSplit` with an option `labelRuns: boolean` when `hideHunkHeaders` is true) that scans contiguous non-`ctx` runs and inserts a lightweight `kind: "run-header"` row before each run carrying `{ runIndex, totalRuns, addCount, delCount, startLine, endLine }`.
- Render `run-header` rows via a shared `DiffRunHeader` component styled with the same neutral strip grammar (`Change N of M · +a −d · lines X–Y`). Context lines remain dimmed (`dimContext`).

### 3. Virtualizer-aware focused hunk / run framing + scroll-away clear (`§3`)
- Because `VirtualDiffList` renders flat sibling rows, represent focus as per-row boundary flags computed purely from the active focus target (`focusBlock: "none" | "single" | "first" | "middle" | "last"`):
  - `"first"` / `"single"`: top `2px` `var(--accent)` border, top rounded corners, left/right dashed amber border (`border-amber-400/60`), and active amber badge (`Hunk N of M` / `Change N of M`) in the header/run-header row.
  - `"middle"`: left/right dashed amber border + subtle warm wash (`bg-amber-400/[0.03]`).
  - `"last"` / `"single"`: bottom `2px` `var(--accent)` border, bottom rounded corners, left/right dashed amber border.
- **Scroll-away clear without fighting programmatic scroll:** Track a short programmatic-scroll window (ref timestamp or `requestAnimationFrame` guard set when `scrollToKey` triggers `scrollToIndex`). On user-initiated scroll events outside that window, check whether the focused block's virtual row range `[startRow, endRow]` is completely outside the visible virtualizer range; if so, clear the local `focusFrameVisible` flag. Re-enable `focusFrameVisible` whenever `focusScrollKey(focus)` changes (next/prev step or fresh landing).

### 4. Framed split pane headers + `sideLabels` derivation (`§4`)
- Extract a dedicated `SplitPaneHeader.tsx` component modeling `SplitConflict.tsx`'s pane header:
  - Structured prop `sideLabels?: [SplitSideMeta, SplitSideMeta]` where `SplitSideMeta = { title: string; subtitle?: string; countLabel?: string }` (supporting backward-compatible tuple `[string, string]` normalization if any existing caller/test passes plain strings).
  - Left/old header: `rounded-lg border` with `DIFF_DEL_BG` surface, rose border tint, square `−` badge (`DIFF_DEL`), bold title, muted mono subtitle, right-aligned `−N lines` chip.
  - Right/new header: `rounded-lg border` with `DIFF_ADD_BG` surface, emerald border tint, square `+` badge (`DIFF_ADD`), bold title, muted mono subtitle, right-aligned `+N lines` chip.
  - When `gutter` is present (`IncludeReview`), insert a `44px` (`GUTTER_WIDTH`) spacer between the two pane headers so they align cleanly over their respective code columns.
- Extract `reviewSideLabels.ts` to derive `[oldSide, newSide]` in `ReviewWorkspace` from `selectedFile.source`, active commit/range route, and `fileDiff` counts (e.g. Unstaged: `Index` vs `Working tree`; Staged: `HEAD` vs `Staged (index)`; Commit: `<parentSha>` vs `<commitSha>`; Range: `<base>` vs `<head>`).

### 5. `ReviewHeader` hunk counter + responsive degradation (`§5`)
- Add `differencePosition?: { current: number | null; total: number }` to `ReviewHeader` props and pass `{ current: hunkNav.index, total: navTargets.length }` from `ReviewWorkspace`.
- Forward `position={layout.tier !== REVIEW_HEADER_TIER.Overflow ? differencePosition : undefined}` to `DiffHunkNavButtons` so `2 / 3` renders inline in `Full` and `Compact` tiers and hides cleanly in `Overflow` without wrapping or overflowing narrow panes (preserving #734 invariants).

### 6. Consolidated single status footer (`§6`)
- Extract `ReviewStatusFooter.tsx` to replace the stacked `h-8` notice bars in `ReviewWorkspace.tsx` (`wholeFileTooLong`, `wholeFileStagingNotice`, `whitespaceIgnored`).
- Render a single bottom footer strip below the diff when one or more notices are active: amber info/warning icon chip, `·`-joined concise notice messages, and an optional primary action button (e.g. `Show whitespace` resetting `diffWhitespace` to `DiffWhitespace.None` when whitespace-ignore is active).

### 7. Size-ceiling & module split plan (`bun run sizes` <= 400 lines)
Several touched files are already in the 200–380 line watch band:
- `ReviewWorkspace.tsx` (379 lines) → extract `ReviewStatusFooter.tsx` and `reviewSideLabels.ts` so `ReviewWorkspace.tsx` drops below ~340 lines.
- `SplitDiff.tsx` (339 lines) → extract `SplitPaneHeader.tsx` (~80 lines) so `SplitDiff.tsx` stays ~320–345 lines.
- `DiffBody.tsx` (329 lines) → extract `HunkCardHeader.tsx` (hosting `HunkCardHeader` + `DiffRunHeader` + focus-row border helpers) so `DiffBody.tsx` drops to ~270 lines.
- `diffRows.ts` (113 lines) → add pure full-file run-header splicing + focus-range boundary calculation (~60 lines; stays well under 200).
- Update `scripts/check-coverage.mjs` if any extracted/moved file needs coverage baseline alignment, and add unit/UI tests for all new modules.

## Risks / Trade-offs

- **Virtualizer row height estimation:** `run-header` rows (24–26px) and focused borders (2px inset shadow / border) must not cause scroll-jump jitter in `VirtualDiffList`. Using `box-shadow` for the 2px top/bottom accent rule avoids changing row box height at all, keeping `VirtualDiffList` measurements rock-solid.
- **Interaction with #793 (`diff-land-on-first-change`):** Both changes touch `ReviewWorkspace` and `diff-hunk-nav`. By reading `focus` / `hunkNav.index` from existing props/hooks without altering `useHunkNavigation`'s landing contract, this change composes cleanly whether #793 lands before or after #794.
- **i18n completeness:** New UI strings (run label, focused hunk badge, pane titles/subtitles, footer action) must be added across all 6 locale files (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`) in `review.json`.
