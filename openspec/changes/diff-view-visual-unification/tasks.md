# Tasks

## 1. Pure Diff Row & Side-Label Models

- [ ] 1.1 Extend `src/features/review/diffRows.ts` with a pure helper to splice `run-header` rows (`runIndex`, `totalRuns`, `addCount`, `delCount`, `startLine`, `endLine`) before each contiguous non-context run when `hideHunkHeaders` is true, plus a pure helper to compute per-row focus boundary roles (`"none" | "single" | "first" | "middle" | "last"`) for the active focused hunk or full-file run.
- [ ] 1.2 Add `src/features/review/reviewSideLabels.ts` to derive structured `[oldSide, newSide]` pane header metadata (`title`, optional `subtitle`, `countLabel`) from `selectedFile.source`, active commit/range route, and `FileDiff` counts.

## 2. Syntax Highlighting, Neutral Hunk Headers & Focused Block Framing

- [ ] 2.1 Thread optional `lang?: Language` through `UnifiedLine` (`src/features/review/DiffBody.tsx`) and `SplitHalf` (`src/features/review/SplitDiff.tsx`) into `Tokens`, and compute `useMemo(() => languageForPath(file.path), [file.path])` in `UnifiedDiff`, `SplitDiff`, `VirtualUnifiedDiffBody`, `UnifiedDiffBody`, `IncludeReview`, `PrDiffList`, and `StackedReviewList`.
- [ ] 2.2 Extract `src/features/review/HunkCardHeader.tsx` (keeping `DiffBody.tsx` well under the 400-line ceiling): replace violet styling with neutral surface framing (`bg-black/[0.03] dark:bg-white/[0.04]`, muted mono `@@`, changed-line chip, right-aligned `Stage` / `Unstage` pill), add `DiffRunHeader` for `Full file` per-run labels, and add active-focus header styling (`Hunk N of M` / `Change N of M` amber badge) + row-level focus-frame border classes (2px inset `var(--accent)` top/bottom + amber dashed side outline).
- [ ] 2.3 Wire active focused-block framing and scroll-away dismissal (ignoring programmatic `scrollToIndex` windows, clearing when the focused row range scrolls out of view, and re-enabling on new `focusScrollKey`) in `UnifiedDiff.tsx` and `SplitDiff.tsx`.

## 3. Framed Split Pane Headers, Header Counter & Consolidated Status Footer

- [ ] 3.1 Extract `src/features/review/SplitPaneHeader.tsx` modeling `SplitConflict.tsx` with rose (`DIFF_DEL_BG` / `−`) and emerald (`DIFF_ADD_BG` / `+`) framed pane headers, bold title, muted mono subtitle, and right-aligned line-count chip, while preserving the `44px` (`GUTTER_WIDTH`) center spacer when `gutter` is rendered (`IncludeReview`).
- [ ] 3.2 Update `SplitDiff.tsx` and `IncludeReview.tsx` to render `SplitPaneHeader`, and pass derived `sideLabels` from `ReviewWorkspace.tsx`.
- [ ] 3.3 Add `differencePosition?: { current: number | null; total: number }` to `ReviewHeader.tsx`, pass `{ current: hunkNav.index, total: navTargets.length }` from `ReviewWorkspace.tsx`, and gate inline display on `layout.tier !== REVIEW_HEADER_TIER.Overflow` so narrow headers stay single-line.
- [ ] 3.4 Extract `src/features/review/ReviewStatusFooter.tsx` and replace the stacked notice bars in `ReviewWorkspace.tsx` (`wholeFileTooLong`, `wholeFileStagingNotice`, `whitespaceIgnored`) with a single bottom status footer strip carrying a status icon, combined message, and contextual primary action (e.g., `Show whitespace`).

## 4. Internationalization

- [ ] 4.1 Add localized strings for split pane titles/subtitles, full-file run labels, focused hunk/change badges, and consolidated status footer labels/actions across all six `review.json` locale files (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`).

## 5. Tests

- [ ] 5.1 Add unit tests for `diffRows.ts` (full-file run-header splicing and focus-boundary classification) and `reviewSideLabels.ts` (unstaged, staged, commit, range).
- [ ] 5.2 Add UI tests verifying language-aware syntax highlighting + word-diff overlay on `UnifiedDiff` / `SplitDiff`, neutral `HunkCardHeader` (no violet classes), `Full file` run labels, focused hunk frame rendering + manual scroll-away clear, `SplitPaneHeader` with and without Include gutter, `ReviewHeader` `current / total` counter in `Full`/`Compact` vs `Overflow` tiers, and `ReviewStatusFooter` consolidation + `Show whitespace` action.
- [ ] 5.3 Update `scripts/check-coverage.mjs` baseline keys if any extracted files require baseline alignment.

## 6. Verification

- [ ] 6.1 Run frontend verification gates inside `GitLane/`: `bun check`, `bun run lint`, `bun run test`, `bun run test:coverage && bun run coverage`, `bun run sizes`, `bun run cycles`, and `bun run build`.
