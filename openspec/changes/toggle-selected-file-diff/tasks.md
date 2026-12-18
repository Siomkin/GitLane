# Tasks

## 1. Store & Pure Helpers

- [ ] 1.1 Add pure active-row helpers `activeCommittedFilePath`, `activeWorkingFilePath`, and `activeRepoFilePath` to `src/store/centerView.ts`.
- [ ] 1.2 Add `toggleCommitFileGuarded`, `toggleWorkingFileGuarded`, and `toggleRepoFileGuarded` to `src/store/guardedExits.ts`, using `deriveCenterView(centerViewInputOf(...))` and routing all close/open exits through `guardDirtyFileView` / `returnToGraphGuarded`.

## 2. UI Components

- [ ] 2.1 Update `src/features/changes/FileRow.tsx` to expose `aria-current={active || undefined}` on the file row button (matching `TreeFileRow` and `repo-files/rows.tsx`).
- [ ] 2.2 Update `src/features/changes/CommitInspector.tsx` to derive `activePath` with `useCenterView()` + `activeCommittedFilePath` and call `toggleCommitFileGuarded` from `onSelect`.
- [ ] 2.3 Update `src/features/changes/merged-selection/MergedSelectionInspector.tsx` to derive `activePath` with `useCenterView()` + `activeCommittedFilePath` and call `toggleCommitFileGuarded` from `onSelect`.
- [ ] 2.4 Update `src/features/changes/range-selection/RangeSelectionInspector.tsx` to derive `activePath` with `useCenterView()` + `activeCommittedFilePath` and call `toggleCommitFileGuarded` from `onSelect`.
- [ ] 2.5 Update `src/features/changes/WorkingInspector.tsx` to derive per-section `activePath` with `useCenterView()` + `activeWorkingFilePath` (matching `unstaged`/`staged` bucket in Staging-area view, path-only in Include view) and route row clicks through `toggleWorkingFileGuarded`.
- [ ] 2.6 Update `src/features/repo-files/FilesPanel.tsx` to derive `activePath` with `useCenterView()` + `activeRepoFilePath` and route row clicks through `toggleRepoFileGuarded`.

## 3. Tests

- [ ] 3.1 Add unit tests in `src/store/centerView.test.ts` covering `activeCommittedFilePath`, `activeWorkingFilePath` (graph vs review, partially staged buckets, Include view, non-review overlays), and `activeRepoFilePath` (worktree vs commit oid, inline diff edit `surface: "diff"`, non-file overlays).
- [ ] 3.2 Add unit tests in `src/store/guardedExits.test.ts` covering `toggleCommitFileGuarded`, `toggleWorkingFileGuarded`, and `toggleRepoFileGuarded` (toggle-close without re-fetching, re-open on next click, dirty inline/file draft confirm/decline, active save toast block, in-flight diff load cancellation), and remove the unneeded `WorkingInspector.tsx` raw `selectFile` exemption from `ALLOWED`.
- [ ] 3.3 Add component tests in `src/features/changes/CommitInspector.test.tsx`, `src/features/changes/merged-selection/MergedSelectionInspector.test.tsx`, and `src/features/changes/range-selection/RangeSelectionInspector.test.tsx` verifying click-to-toggle close, active-state clearing, focus staying in the file list, and non-toggle when another center view covers the diff.
- [ ] 3.4 Add component tests in `src/features/changes/WorkingInspector.test.tsx` and `src/features/changes/IncludeFileSection.test.tsx` verifying no pre-highlight on the graph, click-to-toggle close in Staging-area and Include views, partially staged bucket switching vs closing, and dirty inline diff edit confirmation on toggle-close.
- [ ] 3.5 Add component tests in `src/features/repo-files/FilesPanel.test.tsx` verifying click-to-toggle close for worktree and commit file views, switching when the same path belongs to a different commit context, dirty editor confirmation on toggle-close, and no active highlight while inline diff edit is open.

## 4. Verification

- [ ] 4.1 Run `bun check`, `bun run lint`, `bun run sizes`, and `bun run cycles`.
- [ ] 4.2 Run `bun run test`, `bun run test:coverage && bun run coverage`, and `bun run build`.
