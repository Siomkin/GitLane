# Proposal: Diff View Changes / Full File Toggle & Stepped Context Expansion

**Jira:** None (GitHub issue #726, item 1)
**Process touched:** Rust (`git/status/*`, `commands/status.rs`, `agent/dispatch.rs`), IPC (4-layer lockstep), and Frontend (`src/store/ui/review.ts`, `src/features/review/*`).
**Spec delta:** `openspec/specs/review/diff/spec.md`

## Why

Clicking a modified file in the Staging, Commit, Range, or Compare inspector opens a diff that only displays 3-line hunks, with no way to view the surrounding function, branch, or full file without leaving the diff. A `Whole file` button currently exists only inside `IncludeReview` (`IncludeToolbar`) and is neither persisted nor available on standard diff views.

## What Changes

- **Unified `Changes | Full file` toggle in `ReviewHeader`:**
  - Add a segmented `Changes | Full file` control in `ReviewHeader` beside Whitespace and `Unified | Split` (hidden for binary files and rendered Markdown preview).
  - Persist `diffWholeFile: boolean` (default `false`) in `useUi` (`src/store/ui/review.ts`) so the choice carries across file switches, views, and restarts; remove the duplicate `Whole file` button from `IncludeToolbar`.
- **Full file mode (unfolded & virtualized):**
  - Extend `file_diff`, `commit_file_diff`, `compare_file_diff`, and `selection_diff_file` (and `agent/dispatch.rs`) with an optional `whole_file: Option<bool>` parameter reusing `DiffLayout::WholeFile` (`WHOLE_FILE_CONTEXT = 1 << 24`) from `git/status/differences.rs`.
  - Render the whole file unfolded via `VirtualDiffList` with `@@` hunk headers hidden and unchanged context lines subtly dimmed so edited blocks stand out.
  - Files exceeding `DIFF_LINE_LIMIT` (20,000 lines) fall back automatically to `Changes` (3-line hunks) with an explanatory banner so IPC and the webview never stall.
- **Stepped context expansion in `Changes` mode:**
  - Between hunks and at file boundaries in `Changes` mode, render compact fold bars to expand hidden unchanged lines on demand without losing scroll position:
    - Small gaps (`≤ 40` lines): single `Show all` action.
    - Larger gaps (`> 40` lines): stepped `↓ Show 20` / `↑ Show 20` expansion (20 lines per click, anchored to the adjacent hunk).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `review/diff`: Add persisted `Changes | Full file` diff context toggle across single-file diff views with dimmed unchanged lines and 20k-line fallback, plus stepped 20-line context expansion between hunks in `Changes` mode.

## Non-goals

- Inline editing inside the diff view (tracked separately in `diff-inline-edit`, #726 item 2).
- Whole-file diffs in `StackedReview` multi-file scroll lists or PR remote patch views (which only receive GitHub/GitLab patch hunks).
- Changing `git diff --unified=3` patch extraction for hunk/line staging (`src-tauri/src/git/write/patch_staging/runners.rs`).

## Impact

- **Rust & IPC (4-layer lockstep + remote dispatch):** `src-tauri/src/git/status/{diff,working,commit,compare,selection,differences}.rs`, `src-tauri/src/git/types/diff.rs` (`whole_file: bool` metadata), `src-tauri/src/commands/status.rs`, `src-tauri/src/agent/dispatch.rs`, `src/lib/api/git/*.ts`, `src/lib/api/schemas/diff.ts`.
- **Frontend store & review UI:** `src/store/ui/review.ts`, `src/store/ui.ts`, `src/store/repoSelection/commits.ts`, `src/store/repoFileDiff.ts`, `src/features/review/{ReviewHeader,ReviewWorkspace,UnifiedDiff,SplitDiff,DiffBody,diffRows}.tsx`, `src/features/review/include-diff/IncludeReview.tsx`.
- **Existing patterns to reuse:** `DiffLayout::WholeFile` and `WHOLE_FILE_CONTEXT` in `src-tauri/src/git/status/differences.rs`, `diffMode` / `diffWhitespace` persistence in `src/store/ui/review.ts`, and `hideHunkHeaders` in `SplitDiff.tsx` / `UnifiedDiff.tsx`.
- **Secrets / Auth / IPC risk:** None. Read-only `libgit2` diff queries on existing repository paths; no credentials or write commands added.
