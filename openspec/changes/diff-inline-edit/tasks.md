# Tasks

## 1. Store & Guard Reuse (`fileView.edit` for Diff Surface)

- [x] 1.1 Extend `fileView` in `src/store/fileViewState.ts` and `src/store/centerView.ts` with `surface: "file" | "diff"` so inline diff editing stays inside `ReviewWorkspace` / `IncludeReview` while reusing `isFileViewDirty`, `guardDirtyFileView`, `guardedExits.ts`, and quit/tab/worktree guards; verify in `src/store/centerView.test.ts` and `src/store/guardedExits.test.ts`.
- [x] 1.2 Implement and test local-only `index_file_text` across Rust, command registration, nullable string response and typed IPC wrapper. Add `openInlineDiffEdit` / `closeInlineDiffEdit` helpers (in a sibling module so `src/store/repoFilesActions.ts` stays under the 400-line ceiling) that load the working file + baseline, reuse `beginFileEdit` / `saveFileEdit` / `revertFileEdit`, pause `reconcileFileDiff` clobbering while editing, and trigger `reconcileFileDiff` on save; verify in unit tests.

## 2. Inline Split-Diff Editor Module

- [x] 2.1 Create `src/features/review/inline-edit/alignedDiffModel.ts` sharing Myers diff logic from `src/features/repo-files/file-workspace/lineChanges.ts` to compute live left/right line classifications and scroll-sync anchor mapping; verify with unit tests covering additions, deletions, modifications, and >20k-line bailout.
- [x] 2.2 Create `src/features/review/inline-edit/InlineSplitDiffEditor.tsx` rendering the read-only baseline pane on the left and the editable full-file surface on the right (reusing `FileEditor` backdrop/textarea/⌘S/CRLF mechanics and scroll-syncing the left baseline pane); verify typing, live highlighting, `⌘S` save, and read-only left pane in component tests.

## 3. Header & Review Workspace Integration

- [x] 3.1 Add inline edit header controls (`Revert`, `Save ⌘S`, `Done`, unsaved dot) to `ReviewHeader.tsx` (via a small `ReviewEditControls.tsx` component if needed) plus localized strings in `src/lib/i18n/locales/*/review.json`.
- [x] 3.2 Wire `Edit` in `ReviewWorkspace.tsx` (for `unstaged` diffs) and `IncludeReview.tsx` to enter inline split-diff editing, restore prior diff layout on `Done`, disable staging/Include controls while dirty, and keep `RepoFileWorkspace` handoff for `staged`-only and `commit` diffs; verify in `ReviewWorkspace.test.tsx` and `IncludeReview.test.tsx`.

## 4. Verification

- [x] 4.1 Run `bun check`, `bun run lint`, `bun run test`, `bun run sizes`, `bun run cycles`, and `bun run build` in `GitLane/` and verify all checks pass.
- [x] 4.2 Exercise inline split-diff editing, live diff highlights, `⌘S` save, `Revert`, `Done`, dirty-discard confirmation, and staged/commit fallback live in `bun run tauri dev`.
