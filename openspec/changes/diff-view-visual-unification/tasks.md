# Tasks

## 1. Pure Diff Row, Focus & Side-Label Models

- [ ] 1.1 Extend `src/features/review/diffRows.ts` (and `UnifiedDisplayRow` / `SplitDisplayRow` in `src/features/review/contextExpand.ts`) with a pure helper to splice `run-header` rows (`runIndex`, `totalRuns`, `addCount`, `delCount`, `startLine`, `endLine`, `hunkIndex`, `firstLineIndex`) before each contiguous non-context run when `hideHunkHeaders` is true, plus a pure helper to resolve the active header row index and focused `[startRow, endRow]` visibility range across `Changes` hunk focus, `IncludeReview` sub-hunk difference focus, and `Full file` run focus. Update `src/features/review/diff-hunk-nav/focus/diffFocus.ts` so `Full file` targets resolve to their `run-header` row.
- [ ] 1.2 Add `src/features/review/reviewSideLabels.ts` to derive structured `[oldSide, newSide]` pane header metadata (`title`, optional `subtitle`, `countLabel`) across all five `CommitDiffRoute` arms (`Working` unstaged/staged with unborn fallback, `Commit` respecting `inspectParentIndex` and root commits, `Range`, `Selection`, `WorkingUnion`) and `FileDiff` counts.

## 2. Syntax Highlighting, Neutral Hunk Headers & Focused Block Framing

- [ ] 2.1 Add optional `lang?: Language` to `DiffLineText` (`src/features/review/DiffLineText.tsx`, forwarding to `Tokens`), thread `lang` through `UnifiedLine` (`src/features/review/DiffBody.tsx`) and `SplitLine` → `SplitHalf` (`src/features/review/SplitDiff.tsx`), and compute `useMemo(() => languageForPath(path), [path])` in `UnifiedDiff`, `SplitDiff`, `VirtualUnifiedDiffBody` (including `"expanded"` context rows), `UnifiedDiffBody`, `PrDiffList`, and `StackedReviewRow`.
- [ ] 2.2 Extract `src/features/review/HunkCardHeader.tsx` (keeping `DiffBody.tsx` well under the 400-line ceiling): replace violet styling with neutral surface framing (`bg-black/[0.03] dark:bg-white/[0.04]`, `h-9`, muted mono `@@`, `4px`-radius changed-line chip, always-visible right-aligned `Stage` / `Unstage` pill with vertical clearance from the top rule), add `DiffRunHeader` for `Full file` per-run labels, and add flush active-header styling (`bg-[var(--accent-soft)]`, `box-shadow: inset 0 2px 0 var(--accent)`, plain `font-semibold text-[color:var(--accent)]` `Hunk N of M` / `Change N of M` / `Diff N of M` label — no inset box or borders around code rows).
- [ ] 2.3 Add programmatic-scroll guarding and non-overscanned viewport-bounds focus dismissal (`focusedRange`, `onFocusScrolledOut`) to `src/features/review/VirtualDiffList.tsx`, and wire `DiffRunHeader`, flush active-header highlighting, and scroll-away dismissal in `UnifiedDiff.tsx`, `SplitDiff.tsx`, and `VirtualUnifiedDiffBody.tsx` (plus difference ordinal/span passing in `IncludeReview.tsx`).

## 3. Framed Split Pane Headers, Header Counter & Consolidated Status Footer

- [ ] 3.1 Extract `src/features/review/SplitPaneHeader.tsx` modeling `SplitPane.tsx` with rose (`DIFF_DEL_BG` / `−`) and emerald (`DIFF_ADD_BG` / `+`) framed pane headers, bold title, muted mono subtitle, and right-aligned line-count chip, while preserving the `44px` (`GUTTER_WIDTH`) center spacer when `gutter` is rendered (`IncludeReview`).
- [ ] 3.2 Update `SplitDiff.tsx` to render `SplitPaneHeader`, update `IncludeReview.tsx` to pass structured `SplitSideMeta` (`HEAD` + `headOid` subtitle + `−N` chip vs `Working tree` + `+N` chip), and pass derived `sideLabels` from `ReviewWorkspace.tsx` (reading `inspectParentIndex` and `summary?.headOid`).
- [ ] 3.3 Add `differencePosition?: { current: number | null; total: number }` to `ReviewHeader.tsx`, pass `{ current: hunkNav.index, total: navTargets.length }` from `ReviewWorkspace.tsx`, gate inline display on `layout.tier !== REVIEW_HEADER_TIER.Overflow`, and add `shrink-0 whitespace-nowrap` to the counter `<span>` in `src/features/review/diff-hunk-nav/controls/DiffHunkNavButtons.tsx`.
- [ ] 3.4 Extract `src/features/review/ReviewStatusFooter.tsx` and replace the stacked notice bars in `ReviewWorkspace.tsx` (`wholeFileTooLong`, `wholeFileStagingNotice`, `whitespaceIgnored`), `IncludeReview.tsx` (`tooLong`, `reason`), and `DiffPane.tsx` (`wholeFileTooLong`)—coordinated with `FullDiffNotice` / `DiffTruncatedNotice` so truncated diffs never stack two bottom footers—rendering each notice in its own `<span>` separated by `·` plus the contextual primary action (`Show whitespace`, `Show full diff`, or `Switch to Changes`).

## 4. Internationalization

- [ ] 4.1 Add localized strings for split pane titles/subtitles, full-file run labels, focused hunk/change badges, and consolidated status footer labels/actions across all seven `review.json` locale files (`en`, `de`, `es`, `fr`, `ja`, `ru`, `zh-CN`).

## 5. Tests

- [ ] 5.1 Add unit tests for `diffRows.ts` / `diffFocus.ts` (full-file run-header splicing, run-header focus targeting, and active header + focused row-range resolution across `Changes`, `IncludeReview` sub-hunk, and `Full file`) and `reviewSideLabels.ts` (unstaged, staged/unborn, commit with merge `inspectParentIndex` and root fallback, range, selection, working union).
- [ ] 5.2 Add/update UI tests verifying language-aware syntax highlighting + word-diff overlay (including expanded rows) on `UnifiedDiff` / `SplitDiff` / `VirtualUnifiedDiffBody`, neutral `HunkCardHeader` (no violet classes), `Full file` run labels, flush active-header highlighting + manual scroll-away clear past the viewport (not overscan), `SplitPaneHeader` with and without Include gutter (updating `IncludeReview.test.tsx`), `ReviewHeader` `current / total` counter in `Full`/`Compact` vs `Overflow` tiers, and `ReviewStatusFooter` consolidation across `ReviewWorkspace` / `IncludeReview` / `DiffPane` including `Show whitespace` and truncation coordination.
- [ ] 5.3 Update `scripts/coverage-baseline.json` (via `bun run coverage:update`) if any extracted files require baseline alignment.

## 6. Verification

- [ ] 6.1 Run frontend verification gates inside `GitLane/`: `bun check`, `bun run lint`, `bun run test`, `bun run test:coverage && bun run coverage`, `bun run sizes`, `bun run cycles`, and `bun run build`.
