# Design: Diff View Changes / Full File Toggle & Stepped Context Expansion

## Context

See `proposal.md` for motivation. `src-tauri/src/git/status/differences.rs` already implements `DiffLayout::WholeFile` (`WHOLE_FILE_CONTEXT = 1 << 24`) with automatic fallback to 3-line hunks when `whole.truncated` exceeds `DIFF_LINE_LIMIT` (20,000 lines). All other single-file diff endpoints (`file_diff`, `commit_file_diff`, `compare_file_diff`, `selection_diff_file`) currently hardcode `.context_lines(3)`.

## Goals / Non-Goals

**Goals:**
- Reuse `libgit2` read engine (`DiffLayout::WholeFile` / `WHOLE_FILE_CONTEXT`) across all single-file diff commands so `Changes` and `Full file` work uniformly across Staging, Include, Commit, Range, Selection, and Compare views (both local and remote SSH via `gitlane-agent`).
- Keep `Full file` unfolded and virtualized via `VirtualDiffList` (matching `IncludeReview`) while dimming unchanged context lines (`ctx`) so edits remain scannable.
- Provide bounded 20-line stepped expansion in `Changes` mode without adding an unbounded full-file dump on click.

**Non-Goals:**
- Changing the write engine (`git/write/patch_staging/runners.rs` remains pinned to `git diff --unified=3`).
- Inline editing in the diff view (handled by `diff-inline-edit`).
- Adding any new Tauri plugin or JS dependency (checked `docs/tauri-plugin-decisions.md`).

## Decisions

### 1. Engine & 4-Layer IPC Contract
- **Engine:** `libgit2` read (`git/status/*`), wrapped in `async fn` + `blocking(move || …)`.
- **Four IPC layers kept in lockstep:**
  1. **Rust impl:** Promote `DiffLayout` + `WHOLE_FILE_CONTEXT` into `src-tauri/src/git/status/diff.rs` (shared by `differences.rs`, `working.rs`, `commit.rs`, `compare.rs`, `selection.rs`). When `layout == DiffLayout::WholeFile`, run with `WHOLE_FILE_CONTEXT`; if `truncated` exceeds `DIFF_LINE_LIMIT`, retry with `context_lines(3)` and set `FileDiff.whole_file = false` (otherwise `true`).
  2. **Commands + remote dispatch:** Add optional `whole_file: Option<bool>` to `file_diff`, `commit_file_diff`, `compare_file_diff`, and `selection_diff_file` in `src-tauri/src/commands/status.rs` (registered in `src-tauri/src/lib.rs`) and forward it in `src-tauri/src/agent/dispatch.rs`.
  3. **Types:** Add `#[serde(default)] pub whole_file: bool` to `FileDiff` in `src-tauri/src/git/types/diff.rs` so the frontend can detect fallback (`requested && !diff.wholeFile`).
  4. **TS API:** Add optional `wholeFile?: boolean` to `api.fileDiff`, `api.commitFileDiff`, `api.compareFileDiff`, `api.selectionDiffFile` in `src/lib/api/git/` and `wholeFile` to `src/lib/api/schemas/diff.ts`.

### 2. Zustand Store & Header Unification
- **Store:** Add `diffWholeFile: boolean` (default `false`) + `setDiffWholeFile` + `sanitizeDiffWholeFile` to `ReviewSlice` in `src/store/ui/review.ts` (persisted via `persistedReview`, sanitized in `src/store/ui.ts`).
- **UI:** Move the toggle into `ReviewHeader.tsx` as a `Changes | Full file` segmented control alongside `Unified | Split`, and remove the duplicate `Whole file` button from `IncludeReview.tsx` (`IncludeToolbar` `extra` slot). Pass `wholeFile` from `useUi` into `fetchSelectedFileDiff` (`src/store/repoSelection/commits.ts`), `reconcileFileDiff` (`src/store/repoFileDiff.ts`), and `useFileDifferences`.

### 3. Staging Safety in Full File Mode
- **Decision:** Because `patch_staging/runners.rs` maps hunk/line indices against `--unified=3`, when `showingWhole` is `true` in `ReviewWorkspace` (Staging view), hide `@@` hunk headers (`hideHunkHeaders={showingWhole}`) and suppress hunk/line stage buttons with a concise single-line banner explaining that hunk/line staging is available in `Changes` mode (while `IncludeReview` continues to support per-difference checkboxes in `Full file` mode via its existing 3-context target mapping).
- **Alternative considered:** Re-mapping whole-file line indices to `--unified=3` hunk indices on the fly in `ReviewWorkspace`. Rejected for PR 2 to avoid duplicating `differences.rs`'s block-splitting logic or risking misaligned patch application.

### 4. Stepped Context Expansion in `Changes` Mode
- **Decision:** Add a small pure model (`src/features/review/contextExpand.ts`) that computes hidden gaps between consecutive hunks (and top/bottom of file when line bounds are known) with `EXPAND_STEP = 20` and `SHOW_ALL_THRESHOLD = 40`. Expanding a gap requests the missing line slice (reusing existing blob/worktree line reads or a compact range fetch) and splices read-only context rows into the rendered `diffRows` list without altering hunk indices used by staging.
- **Size-ceiling plan:** `DiffBody.tsx` (~359 lines) and `SplitDiff.tsx` (~293 lines) are in the 201–400 look band; keep gap calculation and fold-bar rendering in dedicated cohesive modules (`contextExpand.ts` + `ContextFoldRow.tsx`) so existing diff files stay well under the 400-line ceiling.

## Risks / Trade-offs

- **Fallback double-diff cost on >20k-line files** → Only triggers when the user has `Full file` active and opens a >20k-line file; `render_patch` stops immediately at `DIFF_LINE_LIMIT` before retrying at `context_lines(3)`, keeping worst-case latency bounded.
- **Dimmed context contrast in light and dark themes** → Tune context dimming opacity (`opacity-60` or theme token) and verify readability on both `.dark` and light themes.
