# Tasks

## 1. Diff Hunk Navigation Core (`diff-hunk-nav`)

- [ ] 1.1 Update `HunkFocusTarget`, `resolveFocusTarget`, and `focusScrollKey` in `src/features/review/diff-hunk-nav/navigation/hunkNavModel.ts` so scroll-request deduplication keys on `(scrollKey/landingKey, requestId)` when `requestId` is present instead of volatile `lineIndex`, preventing in-place line-index shifts during watcher reconciles from re-triggering scroll.
- [ ] 1.2 Add opt-in `options?: { landOnFirst?: boolean }` to `useHunkNavigation` in `src/features/review/diff-hunk-nav/navigation/useHunkNavigation.ts` so a fresh `key` with `count > 0` initializes at `{ index: 0, requestId: <initial> }` (and returns `index: null, requestId: null` when `count === 0` or `landOnFirst` is false).

## 2. Single-File Diff Surfaces (UI)

- [ ] 2.1 Wire `ReviewWorkspace` (`src/features/review/ReviewWorkspace.tsx`) to pass a stable selection+mode `landingKey` (path, source, active route/surface, `diffWholeFile`, `diffWhitespace`, `fileDiffFull`) and `{ landOnFirst: true }` to `useHunkNavigation` (staying under the 400-line file ceiling).
- [ ] 2.2 Add an optional `landingKey?: unknown` prop to `DiffPane` (`src/features/history-inspect/DiffPane.tsx`), pass `landingKey ?? diff` with `{ landOnFirst: true }` to `useHunkNavigation`, and pass stable `landingKey` props from `CompareView` (`src/features/history-inspect/CompareView.tsx`) and `FileHistoryView` (`src/features/history-inspect/file-history/FileHistoryView.tsx`).
- [ ] 2.3 Update `IncludeReview` (`src/features/review/include-diff/IncludeReview.tsx`) to key `nav` on `(path, wholeFile, diffWhitespace)` with default `edge: "first"` and monotonic `requestId`, preserve explicit `edge: "last"` from `openFile`, and pass `requestId`/stable scroll key into `focus` so checkbox toggles and background `changes` refreshes do not re-scroll.

## 3. Tests

- [ ] 3.1 Update and expand unit tests in `src/features/review/diff-hunk-nav/navigation/useHunkNavigation.test.tsx` and `hunkNavModel` tests to cover `landOnFirst: true` (initial index `0`, first step to `1`, `count === 0` no-op, default `false` unchanged) and `focusScrollKey` stability across `lineIndex` shifts.
- [ ] 3.2 Update existing assertions and add tests in `src/features/review/ReviewWorkspace.hunkNav.test.tsx` and `src/features/review/contextExpand.ui.test.tsx` for Full file initial landing (Unified & Split), mode toggle landing, watcher-reconcile stability (including shifted line indices above the first change), and empty `navTargets`.
- [ ] 3.3 Update and expand `src/features/history-inspect/DiffPane.hunkNav.test.tsx` for initial `1 / N` landing in whole-file mode and stable `landingKey` across in-place `diff` replacement (working-tree compare refresh).
- [ ] 3.4 Add tests for `IncludeReview` covering initial landing on difference 1 (`edge: "first"`), preserving `edge: "last"` on cross-file backward navigation, and no re-scroll on checkbox toggle / `changes` refresh.

## 4. Verification

- [ ] 4.1 Run `bun check`, `bun run lint`, `bun run test`, `bun run test:coverage && bun run coverage`, `bun run sizes`, `bun run cycles`, and `bun run build` in `GitLane/`.
