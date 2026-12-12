# Proposal

- **Jira key:** None (tracked in GitHub issue #708).
- **Processes touched:** Rust (`src-tauri/src/git/status/`, `src-tauri/src/commands/status.rs`, `src-tauri/src/agent/dispatch.rs`), IPC (4-layer Tauri command signatures + `src/lib/api/git/`), and frontend (`src/store/ui/review.ts`, `src/store/repo*`, `src/features/review/`, `src/features/changes/changes-workspace/`, `src/features/history-inspect/`, `src/lib/wordDiff.ts`, `src/locales/`).
- **Capabilities delta'd:** `openspec/specs/review/diff/`, `openspec/specs/changes/patch-staging/`.

## Why

Reviewing commits or working-tree changes that reformat code, convert tabs/spaces, or clean up trailing whitespace currently floods every diff view with whitespace noise because GitLane passes no whitespace-ignoring flags to `libgit2`. Adding a persisted ignore-whitespace selector lets reviewers isolate meaningful code changes across local diff surfaces without losing sight of which files were modified or risking corrupted partial staging.

## What Changes

- **Persisted whitespace-ignore preference (`DiffWhitespace`):** Introduce a four-level diff whitespace mode matching Git / `libgit2`:
  - `none` — show all whitespace changes (default)
  - `eol` — ignore whitespace at end of line (`--ignore-space-at-eol`)
  - `change` — ignore changes in whitespace amount (`-b`)
  - `all` — ignore all whitespace (`-w`)
  Persist it globally in the UI store alongside `diffMode` (following `src/store/ui/review.ts` and `src/store/ui.ts` sanitizer conventions).
- **Backend & remote-agent diff options:** Add a `DiffWhitespace` enum and apply it to `git2::DiffOptions` across all single-file diff reads (`file_diff`, `commit_file_diff`, `diff_range_file`, `compare_file_diff`, `selection_diff_file`, `working_file_differences`, plus stash/rename fallbacks). Expose an optional `whitespace` parameter on each corresponding Tauri command (defaulting to `none` for backward compatibility) and forward it through `src-tauri/src/agent/dispatch.rs` so remote SSH repositories behave identically.
- **Truthful file lists & empty-diff notice:** Keep changed-file lists (`working_changes`, `commit_files`, `diff_range`, `compare_refs`, `selection_diff`) unfiltered so modified files never vanish from staging or commit views; when an active whitespace filter leaves a file with no hunks, display an explicit "Whitespace-only changes hidden" notice in the diff view (extending `emptyDiffNotice` in `src/features/review/diffRows.ts`).
- **Diff toolbar controls & cache invalidation:** Add a shared whitespace-mode selector (using `src/components/ui/Select.tsx`) to local diff toolbars (`ReviewHeader`, `ChangesWorkspace`, `StackedReview`, `InspectHeader` for Compare and File History). Include the active whitespace mode in diff cache keys and refetch/reconcile active diffs when the user switches modes.
- **Whitespace-aware inline word highlighting:** Update `wordDiff` (`src/lib/wordDiff.ts`) and `wordMarks` (`src/features/review/wordMarks.ts`) so ignored whitespace differences on modified lines are not highlighted as inline token edits.
- **Partial-staging safety guard:** Disable hunk staging, line staging, and Include-view difference staging/reverting with an explicit tooltip/banner whenever an ignore-whitespace mode is active (extending `src/features/review/hunkActions.ts` and `src/features/review/include-diff/IncludeReview.tsx`), preventing mismatched patch application against filtered hunks.

## Capabilities

### New Capabilities

_(None — all requirements extend existing capabilities.)_

### Modified Capabilities

- `review/diff`: Add four-level persisted ignore-whitespace filtering across local diff views (single-file review, stacked review, multi-file changes review, Include view, compare view, and file history), whitespace-only empty-diff messaging, cache invalidation on mode change, and whitespace-aware inline word highlighting, while keeping file lists unfiltered and excluding forge PR diffs.
- `changes/patch-staging`: Disable partial staging (hunk, line, and Include-view difference staging/unstaging) and difference revert with an explicit explanation whenever an ignore-whitespace mode is active, preserving byte-for-byte staging correctness.

## Non-goals

- **PR diffs (`pull_request_diff`):** Forge-served unified patches cannot be filtered server-side by `libgit2`; PR diff views stay unchanged (client-side PR patch filtering may be considered separately).
- **Filtering changed-file lists or `+/-` file-list badges:** File lists continue to reflect real Git deltas so whitespace-only files remain visible and stageable as whole files.
- **`--ignore-blank-lines` (`ignore_blank_lines`) flag:** Orthogonal to the four-level whitespace selector; out of scope here.
- **AI prompt patch helpers (`staged_patch`, `diff_patch`):** Prompts need exact patches; they remain unfiltered.
- **Allowing partial staging under ignored whitespace:** Whole-file stage/unstage remains available, while partial hunk/line/difference writes require exact diffs (`none`).

## Impact

- **Existing patterns to follow:**
  - Persisted review preference & sanitizer: `src/store/ui/review.ts` (`diffMode` / `sanitizeDiffMode`) and `src/store/ui.ts`.
  - Optional diff mode parameter on commands: `DiffLimit::from_full` and `DiffLayout::from_whole_file` in `src-tauri/src/commands/status.rs` and `src-tauri/src/git/status/diff.rs`.
  - Partial-staging unavailable guards: `hunkPatchUnavailableReason` in `src/features/review/hunkActions.ts` and `wholeFileReason` in `src/features/review/include-diff/includeDiffModel.ts`.
  - Custom dropdown primitive: `src/components/ui/Select.tsx` (raw `<select>` is forbidden by `no-raw-select.test.ts`).
- **Secrets / Auth / IPC risk:** None — `whitespace` is a closed 4-value enum (`"none" | "eol" | "change" | "all"`), never carries user secrets or tokens, and only affects read-only `libgit2` diff formatting. All new optional IPC parameters must pass existing `commands/registration_tests/` parity and remote-split checks (including `agent/dispatch.rs`).
