# Design: Inline Split-Diff Editing for Working-Tree Files

## Context

Unstaged editing reads the stage-zero index blob through libgit2 in `git/status/files.rs`, an async blocking `commands/files.rs` command registered in `lib.rs` and classified LOCAL_ONLY, and a typed `files.ts` wrapper returning a nullable string. Include uses `repo_file_head_text`. Both use `repo_file_text` and the existing atomic write lease. The editor displays both buffers independently of the Full file toggle.

Currently:
- `FileEditor.tsx` renders a transparent `<textarea>` over a `<Tokens>` backdrop with scroll-synced gutter, `⌘S` save, CRLF round-tripping, and a 20,000-line highlight cap.
- `lineChanges.ts` computes Myers O(ND) diffs in pure TS (`useDeferredValue`).
- `repoFilesActions.ts` owns `fileView` + `fileView.edit` (draft, dirty detection, atomic save with exact-state lease, watcher pause while editing, and `guardDirtyFileView`).

## Goals / Non-Goals

**Goals:**
- Reuse `useRepo`'s `fileView.edit` state and `guardDirtyFileView` so dirty-draft protection, atomic saves, CRLF preservation, and watcher safety have a single source of truth — never duplicate editor state in a second store.
- Render a scroll-synced split diff where the left pane is read-only baseline (`HEAD` for Include view, `Index` for unstaged diff) and the right pane is the editable full buffer.
- Keep `ReviewHeader.tsx`, `ReviewWorkspace.tsx`, and `IncludeReview.tsx` under the 400-line size ceiling by isolating the inline split-diff editor into a dedicated folder module `src/features/review/inline-edit/`.

**Non-Goals:**
- Third-party editor frameworks (CodeMirror, Monaco) — stays zero-dependency on top of `FileEditor`'s proven textarea-over-backdrop architecture.
- Editing staged-only (index) or historical commit diffs inline.

## Decisions

### 1. Single Edit-Session State (`useRepo` `fileView.edit` Reuse)
- **Decision:** Add an `editSurface: "file" | "diff"` discriminator (or lightweight `openInlineDiffEdit(path, baseline)`) on `fileView` in `src/store/repoFilesActions.ts` so `deriveCenterView` keeps `ReviewWorkspace` / `IncludeReview` mounted when `editSurface === "diff"`, while every existing guard (`isFileViewDirty`, `guardDirtyFileView`, `guardedExits.ts`, window-close / quit / update-restart guards, and `reloadFileView` watcher suppression) works automatically with zero duplicated guard paths.
- **Alternative considered:** Local React `useState` inside `ReviewWorkspace` for the draft text. Rejected because `guardedExits.ts`, tab switching, worktree switching, and app quit only consult `useRepo`'s `fileView` dirty state; local state would silently drop unsaved edits on navigation or quit.

### 2. Aligned Split-Diff Editor Architecture (`src/features/review/inline-edit/`)
- **Decision:** Build a cohesive folder module `src/features/review/inline-edit/`:
  - `alignedDiffModel.ts` — pure Myers op-stream alignment (extending or sharing `myers()` from `src/features/repo-files/file-workspace/lineChanges.ts`) producing paired left/right display rows plus right-side line-to-visual-row offsets.
  - `InlineSplitDiffEditor.tsx` — left read-only baseline pane + right editable pane (transparent `<textarea>` over syntax-highlighted `<Tokens>` backdrop with synchronized vertical/horizontal scroll and matching `LINE_H` / `MONO_FONT` metrics).
  - When a left-side deletion has no counterpart on the right (hatched spacer), keep right-side caret/textarea lines strictly aligned by rendering deletion blocks as synchronized left-pane annotations/markers or matching virtual spacer geometry without desyncing textarea line heights.
  - **Key constraint:** Native `<textarea>` has uniform line height (`LINE_H = 20px`), so inserting arbitrary multi-line blank gaps *inside* a `<textarea>` is impossible without breaking native caret/selection. Therefore:
    - **Right pane** is the continuous full-file `FileEditor` surface (`LINE_H = 20px` per real line, added/modified line background tints on the backdrop, deletion carets in the gutter where baseline lines were removed).
    - **Left pane** renders the read-only baseline synchronized to the right pane's scroll offset (highlighting deleted/modified lines and aligning unchanged anchor lines to the right viewport), so the user gets full side-by-side baseline context with zero caret/selection glitches!
- **Alternative considered:** Per-line `contenteditable` or per-hunk `<textarea>` islands. Rejected because `contenteditable` breaks undo/redo, IME composition, multi-line selection, and copy/paste, and per-hunk textareas break cross-hunk selection and line insertion.

### 3. Header & Mode Transitions
- **Decision:** On clicking `Edit` in an eligible working-tree diff (`unstaged` or `Include`), capture the current `{ diffMode, diffWholeFile }` in local session ref, display the inline split-diff editor with `ReviewHeader` switched to edit controls (`Revert`, `Save ⌘S`, `Done`, unsaved amber dot), and restore the prior view cleanly when `Done` exits edit mode.
- **Watcher reconciliation:** Suppress diff publication during dirty edits. After save refresh the worktree snapshot to update Include and reconcile the clean selected diff. Keep the session visible if the final difference disappears.

### 4. Size-Ceiling Plan
- `ReviewWorkspace.tsx` (~237 lines) and `IncludeReview.tsx` (~306 lines) stay under 350 lines by delegating the inline edit body to `src/features/review/inline-edit/InlineSplitDiffEditor.tsx` and header edit buttons to a small `ReviewEditControls.tsx` helper.
- `repoFilesActions.ts` (~381 lines) is near the 400-line ceiling: extract any new inline-edit open/close helpers into a sibling helper module rather than pushing `repoFilesActions.ts` over 400 lines.

## Risks / Trade-offs

- **Line-alignment drift when large multi-line deletions exist on the left** → Scroll-sync maps the top visible line on the right pane to its corresponding baseline line via the Myers anchor map so both panes stay visually anchored around the cursor even across large deletions.
- **External file change on disk while editing inline** → Existing `write_repo_file` lease (`baseSize` + `baseExpectedState`) rejects silent overwrite and surfaces the conflict error banner inside the editor so the user never loses external edits.
