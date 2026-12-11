# Proposal: Inline Split-Diff Editing for Working-Tree Files

**Jira:** None (GitHub issue #726, item 2)
**Process touched:** Frontend only (React, Zustand `repo` store `fileView.edit` reuse, client-side Myers diff alignment) — no new Rust or IPC commands (reuses existing `repo_file_text`, `commit_file_text`, and atomic `write_repo_file`).
**Spec delta:** `openspec/specs/review/diff/spec.md`

## Why

During diff review, clicking `Edit` currently hands the file off to `RepoFileWorkspace` (a standalone full-file editor), replacing the diff view and discarding the side-by-side diff context. Fixing small issues spotted during review (typos, missing semicolons, wrong arguments) is safer and faster when the user can edit the working-tree side directly beside the read-only baseline.

## What Changes

- **In-place Split-Diff Edit Mode for working-tree diffs:**
  - When clicking `Edit` on an editable local working-tree diff (`unstaged` in `ReviewWorkspace`, or any working-tree file in `IncludeReview`), stay in the diff view instead of navigating to `RepoFileWorkspace`.
  - Automatically enter Full + Split layout for the edit session (restoring the user's prior diff layout on `Done`).
  - Keep the left pane read-only (`HEAD` or `Index` baseline) and render the right pane as an editable surface reusing `FileEditor`'s transparent-textarea + syntax-highlighted backdrop and live Myers diff alignment (`lineChanges.ts`, deferred via `useDeferredValue`).
  - Show `Revert`, `Save (⌘S / Ctrl+S)`, `Done`, and the unsaved amber indicator in `ReviewHeader` while editing.
- **Preserved handoff for non-working-tree diffs & existing guards:**
  - `staged`-only diffs (where the right side is the Git index, not disk) and immutable `commit` / `range` / `compare` diffs keep the existing `Edit` handoff to `RepoFileWorkspace` (opening the current working-tree file) with a clear tooltip.
  - Remote SSH repos, binary files, deleted files, >20k-line files, and mixed-EOL files keep the exact disabled states from `fileViewEditBlockedReason` and `useWorkingTreeFilePresence`.
- **Dirty-draft & staging safety:**
  - Reuse `useRepo`'s `fileView.edit` draft/save/lease state (`beginFileEdit`, `updateFileDraft`, `revertFileEdit`, `saveFileEdit`, `guardDirtyFileView`) so atomic writes (`baseSize` + `baseExpectedState`), CRLF preservation, watcher safety, and discard confirmations on navigation/Esc/Quit work identically to `RepoFileWorkspace`.
  - Disable hunk/line staging and Include checkboxes while the inline diff editor has unsaved changes; trigger `reconcileFileDiff` immediately after a successful save.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `review/diff`: Allow editing the working-tree side directly inside a full split diff while keeping the baseline read-only, updating diff highlights live, and enforcing dirty-draft and staging guards.

## Non-goals

- Editing inside Unified (single-column) diff mode or editing partial hunks without the full buffer.
- Editing directly into the Git index (`staged`-only diffs) or rewriting historical commits.
- Replacing `FileEditor` with a third-party editor library (CodeMirror/Monaco) or adding new dependencies.
- Implementing `Changes | Full file` toggle itself (prerequisite: `diff-full-file-and-context-expand`).

## Impact

- **Store & guards:** `src/store/repoFilesActions.ts`, `src/store/fileViewState.ts`, `src/store/repoFileDiff.ts`, `src/store/guardedExits.ts`.
- **Review & Editor UI:** `src/features/review/ReviewHeader.tsx`, `src/features/review/ReviewWorkspace.tsx`, `src/features/review/include-diff/IncludeReview.tsx`, new folder module `src/features/review/inline-edit/` (split-diff editable surface + aligned Myers row model), reusing `src/features/repo-files/file-workspace/FileEditor.tsx` and `src/features/repo-files/file-workspace/lineChanges.ts`.
- **Existing patterns to reuse:** `FileEditor.tsx` (textarea + `<Tokens>` backdrop + `⌘S` save), `FileViewHeader.tsx` (Revert/Save/Done/dirty dot controls), `repoFilesActions.ts` (`writeRepoFile` lease + `guardDirtyFileView`), and `lineChanges.ts` (deferred Myers diff).
- **Secrets / Auth / IPC risk:** None. Reuses existing local-only `write_repo_file` with exact-state lease; remote repos remain read-only.
