# Tasks

## 1. Width-tier model and i18n strings

- [x] 1.1 Create `src/features/review/reviewHeaderLayout.ts` with typed `REVIEW_HEADER_TIER` (`"full" | "compact" | "overflow"`) and `REVIEW_HEADER_PROFILE` `as const` constants, pure `deriveReviewHeaderTier` / `deriveReviewHeaderMetadata` / `updateLayoutMeasurements`, and `src/features/review/useReviewHeaderLayout.ts` (`ResizeObserver` hook mirroring `BranchSidebar.tsx`), plus unit tests in `src/features/review/reviewHeaderLayout.test.ts` covering `width === 0` fallback, standard text diffs, Markdown diffs/preview, binary, and inline-edit modes; verify with `bunx vitest run src/features/review/reviewHeaderLayout.test.ts`.
- [x] 1.2 Add overflow-menu i18n keys (`header.moreViewOptions`, section labels for layout/context/whitespace/markdown if needed) to all six locale files (`src/lib/i18n/locales/{en,zh-CN,de,es,fr,ru}/review.json`); verify locale parity tests pass with `bunx vitest run src/lib/i18n`.

## 2. Overflow menu and responsive `ReviewHeader`

- [x] 2.1 Create `src/features/review/ReviewHeaderOverflowMenu.tsx` implementing the `…` trigger button (`whitespace-nowrap shrink-0`, `aria-haspopup`, `aria-expanded`, `title`, `aria-label`) and `useDismiss`-backed popover (`gp-pop`, dark mode + `focusRing`) hosting `DiffWhitespaceSelect`, `DiffContextToggle`, `Unified | Split`, and Markdown `Code | Preview` when applicable; verify Escape dismissal and control callbacks in `src/features/review/ReviewHeader.test.tsx`.
- [x] 2.2 Update `src/features/review/DiffContextToggle.tsx` to add `whitespace-nowrap shrink-0` to `segmentButton` and `shrink-0` to its outer group wrapper; verify with `bunx vitest run src/features/review/ReviewHeader.test.tsx`.
- [x] 2.3 Update `src/features/review/ReviewHeader.tsx` to:
  - Wrap the left file-identity cluster in `flex min-w-0 flex-1 items-center gap-2` with `shrink-0` on the file icon, `truncate` on `basename`, and hide `dirname` in `compact`/`overflow` tiers;
  - Add `shrink-0` to the right-hand toolbar container and `whitespace-nowrap shrink-0` to all buttons (`modeButton`, `Edit`, `Graph`, icons);
  - Switch `Edit` and `Graph` to icon-only (hiding `ShortcutHint` and visible text while preserving `title` and `aria-label`) in `compact`/`overflow` tiers;
  - Swap inline secondary view controls for `ReviewHeaderOverflowMenu` in the `overflow` tier while keeping `FileEditControls` (`Revert` / `Save` / `Done`) directly in the header;
  - Verify all three tiers, widening back to `full`, CJK/narrow nowrap classes, and inline-edit behavior with `bunx vitest run src/features/review/ReviewHeader.test.tsx src/features/review/DiffWhitespaceSelect.test.tsx src/features/review/ReviewWorkspace.test.tsx`.

## 3. Sibling header nowrap and shrink hygiene

- [x] 3.1 Add `whitespace-nowrap` (and `shrink-0` where missing) to toolbar buttons and segmented controls in `src/features/repo-files/file-workspace/FileViewHeader.tsx` (`segBtn`, `FileEditControls`, `Edit`), `src/features/history-inspect/InspectHeader.tsx` (back button, `subButton`), `src/features/changes/changes-workspace/ChangesWorkspace.tsx` (right control group, `Stage all`, `Unstage all`, `Graph`, and responsive hiding/truncation for `tickToStage`), and `src/features/review/StackedReview.tsx` (`AI Actions`, `Graph`); verify existing tests pass with `bunx vitest run src/features/repo-files src/features/history-inspect src/features/changes src/features/review/StackedReview.test.tsx`.

## 4. Verification and definition of done

- [x] 4.1 Run frontend typecheck, lint, size/cycle ratchets, full unit test suite, and production build inside `GitLane/`: `bun check && bun run lint && bun run sizes && bun run cycles && bun run test && bun run build` — verify all checks pass with zero errors.
