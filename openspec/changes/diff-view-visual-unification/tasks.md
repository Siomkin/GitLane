# Tasks

## 1. Pure Models

- [x] 1.1 In `src/features/review/diff-view/model/diffRows.ts`, replace `changed` on header rows with `add` / `del`, add the `run-header` row helper for `hideHunkHeaders` (runs split as in `diffNavigationTargets`), and add the helper that walks back from a focus row to its header. Extend `UnifiedDisplayRow` / `SplitDisplayRow` in `contextExpand.ts`.
- [x] 1.2 Add `src/features/review/diff-view/model/reviewSideLabels.ts`: check `selectedFile.source` first, then the `CommitDiffRoute` arms, including unborn `HEAD`, root commit, non-first `inspectParentIndex`, and a commit outside the loaded graph.

## 2. Diff Rows

- [x] 2.1 Add `lang` to `DiffLineText` (forwarded to `CodeTokens`), `UnifiedLine`, and `SplitLine` → `SplitHalf`; pass it from `UnifiedDiff`, `SplitDiff`, `VirtualUnifiedDiffBody`, `UnifiedDiffBody`, `StackedReviewRow`, and `PrDiffList`, including `"expanded"` rows. Update the outdated `CodeTokens` comment.
- [x] 2.2 Extract `HunkCardHeader.tsx` with the neutral strip, `+a −d` chip, always-visible pill, and optional current-block label; add `DiffRunHeader`. Update every `HunkCardHeader` caller.
- [x] 2.3 Render `DiffRunHeader` and the current-block label in `UnifiedDiff`, `SplitDiff`, and `VirtualUnifiedDiffBody`; pass `Diff N of M` from `IncludeReview` when the file has differences.

## 3. Split Sides, Counter & Footer

- [x] 3.1 Add `SplitSideHeader.tsx`, use it in `SplitDiff` (keeping the `GUTTER_WIDTH` spacer), and pass structured `sideLabels` from `IncludeReview` and `ReviewWorkspace`.
- [x] 3.2 Add `differencePosition` to `ReviewHeader`, hide it in the `Overflow` tier, pass it from `ReviewWorkspace`, and add `whitespace-nowrap` to the counter in `DiffHunkNavButtons`.
- [x] 3.3 Add `ReviewStatusFooter.tsx` with the action order `Show full diff` → `Show whitespace` → `Switch to Changes`; use it in `ReviewWorkspace`, `IncludeReview` (never `Show full diff`), and `DiffPane`; remove the notice bars and `FullDiffNotice`.

## 4. Internationalization

- [x] 4.1 Add the new labels, side names, and footer actions to all seven `review.json` files and remove the unused `changedLines*` / `changedLinesStaged*` and `include.headWithOid` keys.

## 5. Tests

- [x] 5.1 Unit tests for run splitting (ordinals match `diffNavigationTargets`), header lookup for hunk, mid-hunk difference, and run targets, and every `reviewSideLabels` case, including a staged file opened while a commit is selected in the graph.
- [x] 5.2 UI tests: syntax colors in unified, split, history, and expanded rows, with word marks on top in unified and split; neutral header and visible pill; run labels; current-block label on open, on step, and after scrolling away; split sides with and without the gutter; counter by tier; footer consolidation, action order, and no `Show full diff` in Include review. Update tests that expect the old labels.

## 6. Verification

- [x] 6.1 Run `bun check`, `bun run lint`, `bun run test:coverage && bun run coverage`, `bun run sizes`, `bun run cycles`, and `bun run build`.
- [ ] 6.2 Check unified, split, `Full file`, Include review, and Compare in the running app in light and dark themes, with a non-green accent as well.
