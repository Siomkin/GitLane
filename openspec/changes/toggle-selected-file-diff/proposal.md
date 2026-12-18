# Proposal

## Why

Clicking an already-selected file in the right-hand changed-files list currently re-triggers `selectFile` over IPC, causing the open diff view to flash and reload instead of closing. Today the only way to leave a single-file diff is pressing `Esc` or reaching across to the back button, which breaks a one-handed mouse review workflow (GitHub issue #762; no Jira key).

## What Changes

- **Toggle-close on changed-file rows (Details tab):** Clicking the file row whose diff is currently open in the center pane deselects it and closes the diff view, returning to the commit graph while keeping keyboard focus in the file list. Applies across all four right-panel changed-file inspectors:
  - `CommitInspector` (single commit / stash)
  - `MergedSelectionInspector` (multi-commit / commits+WIP union)
  - `RangeSelectionInspector` (multi-commit range)
  - `WorkingInspector` (Staging-area view — matching both `path` and `unstaged`/`staged` bucket — and Include view — matching `path`)
- **Truthful active-row highlighting:** Only highlight a file row as active when its diff (or file viewer) is actually the active center workspace (`review-commit`, `review`, or `file`). In particular, viewing the graph with WIP selected no longer pre-highlights the first working file as if its diff were open, and in Staging-area view a partially staged file highlights only the bucket whose diff is open.
- **Consistent toggle-close on the Files tab (#714 parity):** Clicking the already-open file row in `FilesPanel` (matching both `path` and worktree/commit `oid` while `centerView === "file"`) closes the repository file viewer instead of re-fetching it, leaving the active commit or worktree linkage untouched.
- **Dirty-draft and in-flight-save safety:** Every toggle-close routes through the existing dirty-draft guard (`guardDirtyFileView` / `returnToGraphGuarded`), matching `Esc` and back-button behavior: unsaved edits in inline diff edit or the standalone file editor prompt before discarding, declining keeps the editor open, and an active save blocks with the existing "Still saving…" toast.
- **Semantic active state on Path rows:** Add `aria-current={active || undefined}` to `FileRow` (Path view) to match `TreeFileRow` (Tree view) and `repo-files/rows.tsx`.

## Capabilities

### New Capabilities

<!-- None — this extends existing file-list and repo-files behaviors. -->

### Modified Capabilities

- `changes/file-list`: Add toggle-to-close semantics when re-clicking the currently open changed file across commit, merged, range, and working-tree inspectors, with truthful active-row highlighting, focus retention, and dirty-draft protection.
- `repo-files/editor`: Add toggle-to-close semantics when re-clicking the currently open file in the Files tab (`FilesPanel`) while the file viewer is active, reusing the existing dirty-draft confirmation guard.

## Impact

- **Process touched:** Frontend only (`src/`). No Rust, IPC, or Tauri plugin changes.
- **Pattern to follow:** Reuse the existing guarded-exit facade (`src/store/guardedExits.ts`), center-view state machine (`src/store/centerView.ts` + `src/hooks/useCenterView.ts`), and `guardDirtyFileView` (`src/store/repoFilesActions.ts`) rather than introducing a new store or component-level `useEffect`.
- **Secrets / auth / IPC risk:** None. Pure frontend view-routing and selection state; no IPC commands, credentials, or provider tokens are touched or introduced.

## Non-goals

- Changing `Esc` or `BackToGraph` keyboard shortcuts (they keep their existing behavior, including `Esc` closing inline diff edit before leaving the diff).
- Changing `ChangedFileList` arrow-key (`↑`/`↓`) navigation semantics (arrow keys move between rows and never toggle-close a diff).
- Changing how `StackedReview` ("Review all"), `HistoryInspectWorkspace` (compare / file history), or `ConflictWorkspace` open or close.
- Changing `returnToGraph()`'s contract of preserving working `selectedFile` in the store when leaving the Changes tab (only the visual active highlight and toggle predicate check `centerView === "review"`).
- Modifying `FilesPanel`'s commit/worktree linkage (#714) or backend file-listing commands.
