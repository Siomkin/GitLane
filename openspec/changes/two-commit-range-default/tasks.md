# Tasks

## 1. Selection rule

- [x] 1.1 Make `rangeEndpoints` (`src/store/selection/range.ts`) return null unless exactly two distinct ids are given, and reduce the ancestry search to "is either pick an ancestor of the other"; delete the child map and the 3+ extremes. In `range.test.ts`, replace the 3+ and large-selection cases with "three picks return null", and verify the two-pick cases pass unchanged
- [x] 1.2 In `src/store/selection.test.ts`, change "three picks span oldest..newest" to expect the merged route, and add the A, X, B, C two-lane case; verify both pass with no count check added to `commitDiffRoute`
- [x] 1.3 Update the comments that describe the old rule in `selection.ts`, `range.ts`, `viewMode.ts`, `types/data.ts` and `ui/review.ts`; verify `grep -rn "Merged.*default" src/store` finds no outdated text

## 2. Saved choice

- [x] 2.1 In `src/store/ui/review.ts`, make Range the default and the fallback for an unknown value; update the "selection view preference" tests (moved to `src/store/ui/review.test.ts`, as `ui.test.ts` is at its size limit) and verify they pass
- [x] 2.2 In `src/store/ui.ts`, raise the saved version to 3 and drop `selectionView` in `migrateUiState` for versions below 3; add a test that a v2 "merged" loads as Range and a v3 "merged" stays Merged, and update the existing `version` assertion
- [x] 2.3 Update the "selection view mode (#692)" tests in `src/store/repo/selection/selection.test.ts`: two picks resolve to Range, a third pick resolves to Merged, and the saved choice is the same before and after; verify they pass

## 3. Inspectors

- [x] 3.1 Put Range before Merged in `SelectionViewToggle.tsx`, and verify the switch is hidden for three picks because `rangeEndpoints` returns null in `MergedSelectionInspector.tsx`
- [x] 3.2 In `rangeSelection.ts`, extract the set of commits in a range from `selectedCommitsInRange` and use it for both the count and the list; add tests for a gap, two branch tips, a root pick and swapped direction in `rangeSelection.test.ts`
- [x] 3.3 Add an optional set of picked ids to `SelectionCommitList.tsx` that marks other rows "not selected"; add the string to all seven `changes.json` locales and verify the locale parity test passes
- [x] 3.4 Show the list in `RangeSelectionInspector.tsx` under the header, with the existing "not shown" text when the graph holds fewer commits than the range; import the two merged-selection files directly and verify `bun run cycles` passes

## 4. Integration checks

- [x] 4.1 Run `bun run build`, `bun run lint`, `bun run sizes`, `bun run cycles` and `bun run test:coverage && bun run coverage`; verify all pass
- [x] 4.2 In `bun run tauri dev`, on a scratch repository with `P → A → B → C` and a side commit X between the rows: ⌘/Ctrl-click A and C (Range, B marked), add a third commit (Merged, no switch), Shift-select A to C, pick two branch tips, and swap direction; verify each matches the specs in light and dark mode
- [x] 4.3 In the same run, choose Merged for two commits, select three, restart, and select two again; verify Merged is still remembered

## 5. Review fixes

- [x] 5.1 Return Git's empty tree as the base for a root pick in `rangeEndpoints`, and accept it in every range read through one shared `tree_for`; verify with `git/status/tests/range_from_root.rs` for SHA-1 and SHA-256, and the root cases in `range.test.ts` and `rangeSelection.test.ts`
- [x] 5.2 Read a failed range again on refresh while it is on screen (`retryFailedRange`); verify with a store test that also covers a hidden range and a healthy one
- [x] 5.3 Run the frontend and Rust checks, and verify in the running app that the first commit's file is shown and that Refresh recovers a failed range
