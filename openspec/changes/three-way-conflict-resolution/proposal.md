# Proposal

**Jira key:** None (tracked in GitHub issue #761).  
**Processes touched:** Rust (`libgit2` conflict stage reads), IPC (`conflict_file` response extension + Zod schema + remote-agent compatibility), Frontend (3-way merge editor, word-level diff highlights, direct Result editing, auto-advance, and dismissible conflict workspace).  
**Spec delta:** `openspec/specs/conflicts/resolution/`

## Why

User feedback comparing GitLane with IntelliJ IDEA repeatedly points to IDEA's 3-way conflict resolver as the main reason developers keep IDEA open alongside GitLane. While GitLane already supports merge/rebase/cherry-pick/revert/carry/stash conflicts with a worktree-marker 2-over-1 editor (`SplitConflict`), it defaults to an inline stacked view, lacks true 3-way index stage diffs (`Base` / `Ours` / `Theirs`), cannot isolate or one-click apply non-conflicting changes, paints whole conflict lines flat without word-level diff highlights, restricts manual edits to boxed conflict hunks, does not auto-advance to the next unresolved file after staging, and hard-locks the entire center pane so users cannot browse commit history or diffs mid-merge.

## What Changes

- **True 3-way stage reads (`libgit2`):** Extend `conflict_file` to return optional `base` (index stage 1), `ours` (index stage 2), and `theirs` (index stage 3) text alongside the existing worktree `content` for unmerged text files, enforcing the same 8 MiB size cap, symlink/special-mode guard, and UTF-8/NUL binary checks.
- **3-column IDEA-style merge view (`Yours | Result | Theirs`):** Replace the 2-over-1 split layout with a synced-scroll 3-column merge view as the default conflict editor mode (`3-Way` | `Inline`), featuring:
  - Per-hunk left/right accept (`»` / `«`) and discard (`×`) controls in boundary connector gutters with visual ribbons linking each hunk to `Result`.
  - **Apply non-conflicting** one-click action that merges all non-conflicting left-only and right-only hunks into `Result` so only true conflicts remain for manual review.
  - One-click **All Left** (`»`) and **All Right** (`«`) actions, plus per-conflict **Both** and **Undo**.
  - Toggleable **Base** (common ancestor, stage 1) reference strip for the focused conflict.
  - Collapsible `Conflicted files` sidebar (240px when open, compact header file switcher when collapsed) so the 3 columns can use the full window width.
- **Word-level inline diff highlights & real syntax highlighting:** Reuse `src/lib/wordDiff.ts` and `src/lib/highlight.ts` (matching `src/features/review/DiffBody.tsx`) in conflict panes so changed tokens within conflict lines stand out instead of flat full-line tints.
- **Editable `Result` pane:** Allow direct inline editing in the center `Result` column—both inside conflict regions and across the surrounding merged file—while preserving hunk-level decisions, `Undo`, and fingerprint/external-edit staleness safety.
- **Auto-advance & dismissible conflict workspace:**
  - Automatically advance selection to the next unresolved file after staging a file (controlled by an opt-out `Auto-next file` toggle; clicking any resolved file in the list still opens `StagedResult`).
  - Allow leaving `ConflictWorkspace` mid-operation via **Browse repo** (minimizing the conflict view in UI routing state while keeping draft resolutions alive) and re-entering at any time from a persistent top conflict banner (**Resume resolving**) or `Resolve` buttons in the `Changes` inspector.

## Capabilities

### New Capabilities
<!-- None — this extends the existing `conflicts/resolution` capability. -->

### Modified Capabilities
- `conflicts/resolution`: Adds 3-way stage-backed conflict resolution (`Yours | Result | Theirs`, optional `Base`, `Apply non-conflicting`, per-hunk accept/ignore, word-level diff highlighting, full `Result` editing), auto-advance to the next unresolved file on stage, and dismiss/re-enter flow from the normal repository workspace.

## Non-goals

- Launching or configuring external 3-way mergetool binaries (`git mergetool`).
- Replacing or removing the existing `Inline` conflict mode (kept as a narrow-window fallback) or modifying binary/delete-modify whole-file resolution cards.
- Changing how writes execute: all conflict writes (`resolve_conflict_file`, `accept_conflict_side`, `mark_conflict_resolved`, `reconflict_file`, `continue/abort/skip`) stay on real `git` CLI via `src-tauri/src/git/write/conflict_resolution.rs` — never `libgit2`.
- Rewriting AI conflict resolution (`features/conflicts/ai-resolve/`); AI proposals continue landing into `Result` for review before staging.
- Semantic/AST-aware auto-merging beyond standard line-level 3-way diffing.

## Impact

- **Rust / IPC:** `src-tauri/src/git/conflicts/content.rs`, `src-tauri/src/git/types/conflicts.rs`, `src/lib/api/git/types/conflicts.ts`, `src/lib/api/schemas/conflicts.ts`, `src/lib/api/git/conflicts.ts` (extending `ConflictFileContent` with optional `base`/`ours`/`theirs` fields; `conflict_file` is already registered in `src-tauri/src/lib.rs` and `src-tauri/src/agent/dispatch.rs`, so older remote `gitlane-agent` builds degrade gracefully to marker-based mode when stage fields are absent).
- **Frontend:** `src/features/conflicts/` (folder module for 3-way merge model + 3-column UI + Base strip), `src/store/centerView.ts`, `src/store/ui/viewRouting.ts`, `src/hooks/useCenterView.ts`, `src/App.tsx`, `src/features/changes/WorkingInspector.tsx`, and `src/lib/i18n/locales/*/conflicts.json`.
- **Existing modules to reuse:**
  - `src-tauri/src/git/conflicts/content.rs` & `files.rs` (index conflict stage reads + size/binary guards)
  - `src/lib/wordDiff.ts` + `src/lib/highlight.ts` + `src/features/review/DiffBody.tsx` (`Tokens` with word marks)
  - `src/features/repo-files/file-workspace/FileEditor.tsx` (syntax-highlighted transparent-textarea overlay metrics)
  - `src/features/conflicts/conflict-workspace/` (`useConflictWorkspaceModel`, `stagePlanFor`, GL-180 disk revalidation)
- **Secrets / Auth / IPC risk:** None. No credentials, tokens, or user secrets cross IPC. `conflict_file` continues to gate reads strictly to genuine unmerged/staged index paths (`index.conflicts()` / stage 0), refuses symlinks and special modes (`120000`/`160000`), and caps every read at `MAX_WORKTREE_TEXT_BYTES` (8 MiB) with NUL/UTF-8 binary fallback.
