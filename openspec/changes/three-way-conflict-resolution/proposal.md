# Proposal

**Jira key:** None (tracked in GitHub issue #761).  
**Processes touched:** Rust (`libgit2` conflict stage reads), IPC (`conflict_file` response extension + Zod schema + remote-agent compatibility), Frontend (virtualized 3-way merge editor, word-level diff highlights, direct Result editing, auto-advance, and dismissible conflict workspace).  
**Spec delta:** `openspec/specs/conflicts/resolution/`

## Why

User feedback comparing GitLane with IntelliJ IDEA repeatedly points to IDEA's 3-way conflict resolver as the main reason developers keep IDEA open alongside GitLane. While GitLane already supports merge/rebase/cherry-pick/revert/carry/stash conflicts with a worktree-marker 2-over-1 editor (`SplitConflict` + `SplitPane`), it defaults to an inline stacked view, lacks true 3-way index stage diffs (`Base` / `Ours` / `Theirs`), cannot isolate or one-click apply non-conflicting changes, paints whole conflict lines flat without word-level diff highlights, restricts manual edits to boxed conflict hunks, does not auto-advance to the next unresolved file after staging, and hard-locks the entire center pane so users cannot browse commit history or diffs mid-merge.

## What Changes

- **True 3-way stage reads (`libgit2`):** Extend `conflict_file` to return optional `base` (index stage 1), `ours` (index stage 2), and `theirs` (index stage 3) text alongside the existing worktree `content` for unmerged text files, pre-checking ODB header sizes before reading blobs and enforcing the 8 MiB `MAX_WORKTREE_TEXT_BYTES` cap, symlink/special-mode guard, and UTF-8/NUL binary checks.
- **Virtualized 3-column IDEA-style merge view (`Yours | Result | Theirs`):** Replace the 2-over-1 split layout (`SplitConflict.tsx`, `SplitPane.tsx`, `outputBlocks.ts`) with a height-aligned, virtualized 3-column merge view in a single shared vertical scroll container as the default conflict editor mode (`3-Way` | `Inline`), featuring:
  - Per-hunk left/right accept (`»` / `«`) and ignore (`×`) controls in boundary connector gutters with visual ribbons linking visible hunks to `Result`.
  - **Apply non-conflicting** one-click action that merges all pending non-conflicting left-only and right-only hunks into `Result` so only true conflicts remain for manual review, while gating staging until every pending non-conflicting hunk is explicitly applied or ignored (preventing silent reversion).
  - One-click **All Left** (`»`) and **All Right** (`«`) actions, plus per-conflict **Both** and **Undo**.
  - Toggleable **Base** (common ancestor, stage 1) reference strip for the focused conflict.
  - Collapsible `Conflicted files` sidebar (`240px` when open, compact header file switcher when collapsed) so the 3 columns can use the full window width.
- **Word-level inline diff highlights & real syntax highlighting:** Reuse `src/lib/wordDiff.ts`, `src/lib/highlight/index.ts`, and a shared `src/components/ui/CodeTokens.tsx` extracted from `src/features/review/DiffLineText.tsx` so changed tokens within conflict lines stand out instead of flat full-line tints.
- **Editable `Result` pane with CRLF and GL-180 safety:** Allow direct inline editing in the center `Result` column—both inside conflict regions and across surrounding context lines—while preserving the worktree file's EOL style (`\r\n` vs `\n`), hunk-level `Undo`, and fingerprint/external-edit staleness checks.
- **Auto-advance & dismissible conflict workspace:**
  - Automatically advance selection to the next unresolved file after staging a file (controlled by an opt-out `Auto-next file` toggle; clicking any resolved file in the list still opens `StagedResult`).
  - Allow leaving `ConflictWorkspace` mid-operation via **Browse repo** (minimizing the conflict view in UI routing state while keeping draft resolutions and in-flight AI resolve runs alive in a leaf store) and re-entering at any time from a persistent top conflict banner (**Resume resolving**) or `Resolve` / gated commit triggers in `WorkingInspector` and `CommitComposer`.

## Capabilities

### New Capabilities
<!-- None — this extends the existing `conflicts/resolution` capability. -->

### Modified Capabilities
- `conflicts/resolution`: Adds 3-way stage-backed conflict resolution (`Yours | Result | Theirs`, optional `Base`, `Apply non-conflicting`, explicit pending-hunk staging gate, per-hunk accept/ignore, word-level diff highlighting, full `Result` editing), auto-advance to the next unresolved file on stage, and dismiss/re-enter flow from the normal repository workspace.

## Non-goals

- Launching or configuring external 3-way mergetool binaries (`git mergetool`).
- Replacing or removing the existing `Inline` conflict mode (kept as a narrow-window fallback) or modifying binary/delete-modify whole-file resolution cards.
- Changing how writes execute: all conflict writes (`resolve_conflict_file`, `accept_conflict_side`, `mark_conflict_resolved`, `reconflict_file`, `continue/abort/skip`) stay on real `git` CLI via `src-tauri/src/git/write/conflict_resolution.rs` — never `libgit2`.
- Redesigning the AI conflict prompt/session protocol (`features/conflicts/ai-resolve/`); only minimal compatibility updates are in scope (`landProposal.ts` targeting `"three-way"` + marking non-conflicting hunks applied, and keeping active AI runs alive while minimized).
- Semantic/AST-aware auto-merging beyond standard line-level 3-way diffing.

## Impact

- **Rust / IPC:** `src-tauri/src/git/conflicts/content.rs`, `src-tauri/src/git/types/conflicts.rs`, `docs/rules/architecture-rules-rust.md` (§1a bounds table), `src/lib/api/git/types/conflicts.ts`, `src/lib/api/schemas/conflicts.ts`, `src/lib/api/git/conflicts.ts` (extending `ConflictFileContent` with `base`/`ours`/`theirs` defaulting to `null` for older remote `gitlane-agent` builds; `conflict_file` is already registered in `src-tauri/src/lib.rs` and `src-tauri/src/agent/dispatch.rs`).
- **Frontend:** `src/lib/conflictTypes.ts`, `src/components/ui/CodeTokens.tsx`, `src/store/conflictDrafts.ts`, `src/features/conflicts/` (folder module for 3-way merge model + virtualized 3-column UI + Base strip + `ai-resolve/landProposal.ts` & `useAiResolveRuns.ts` updates), `src/store/centerView.ts`, `src/store/ui/viewRouting.ts`, `src/store/repoRefresh/worktreeScope.ts`, `src/hooks/useCenterView.ts`, `src/App.tsx`, `src/features/changes/WorkingInspector.tsx`, `src/features/changes/commit-modal/CommitComposer.tsx`, `src/features/changes/commit-modal/commitComposerModel.ts`, `src/lib/advancedRepoState.ts`, and `src/lib/i18n/locales/*/{conflicts,changes}.json`.
- **Existing modules to reuse:**
  - `src-tauri/src/git/conflicts/content.rs` & `files.rs` (index conflict stage reads + size/binary guards)
  - `src/components/ui/VirtualLines.tsx` + `src/hooks/useVirtualRows.ts` (row virtualization from #802)
  - `src/lib/wordDiff.ts` + `src/lib/highlight/index.ts` + `src/features/review/DiffLineText.tsx` (shared `CodeTokens` with word marks)
  - `src/features/repo-files/file-workspace/FileEditor.tsx` (syntax-highlighted transparent-textarea overlay metrics)
  - `src/features/conflicts/conflict-workspace/` (`useConflictWorkspaceModel`, `stagePlanFor`, GL-180 disk revalidation)
- **Secrets / Auth / IPC risk:** None. No credentials, tokens, or user secrets cross IPC. `conflict_file` continues to gate reads strictly to genuine unmerged/staged index paths (`index.conflicts()` / stage 0), refuses symlinks and special modes (`120000`/`160000`), and caps every read at `MAX_WORKTREE_TEXT_BYTES` (8 MiB per stage via ODB header pre-check) with NUL/UTF-8 binary fallback.
