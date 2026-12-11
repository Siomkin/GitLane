# Design

## Context

See [proposal.md](proposal.md) for motivation and scope, and the delta specs under `specs/` for behavioral requirements.

Today every single-file diff read in GitLane constructs a `git2::DiffOptions` with default whitespace sensitivity. The frontend persists diff presentation preferences (`diffMode`, `selectionView`) in `useUi` (`src/store/ui/review.ts`), while `useRepo` coordinates store-managed diff fetches (`repoSelection/commits.ts`, `compare.ts`, `fileHistory.ts`, `repoFileDiff.ts`) and view-local multi-file surfaces (`useWorkingTreeDiffs.ts`, `StackedReview.tsx`, `useFileDifferences.ts`) cache per-file diffs independently.

**Engine choice:** Pure **`libgit2` read** (`git2::DiffOptions`), running inside existing `async fn` + `blocking(move || …)` commands. No `git` CLI writes and no forge providers are modified. No new Tauri plugins, capabilities, CSP entries, or JS packages are required (`docs/tauri-plugin-decisions.md` unaffected); the UI reuses `src/components/ui/Select.tsx`.

## Goals / Non-Goals

**Goals:**
- Represent the four whitespace modes with one closed enum on both sides of IPC (`none`, `eol`, `change`, `all`) and map them cleanly to `git2::DiffOptions`.
- Thread the optional parameter across all local single-file diff commands and the remote SSH agent (`agent/dispatch.rs`) with backward-compatible defaulting to `none`.
- Keep changed-file lists unfiltered and preserve byte-for-byte partial-staging invariants by disabling hunk, line, and Include-view difference writes whenever `whitespace != none`.
- Synchronize active diff refetching, lazy-diff caches, empty-diff messaging, and inline word highlighting across every local diff surface without breaching the 400-line file-size ceiling.

**Non-Goals:**
- Changing PR diff fetching (`pull_request_diff`), file-list commands (`working_changes`, `commit_files`, `diff_range`, `compare_refs`, `selection_diff`), or AI prompt patch commands (`staged_patch`, `diff_patch`).
- Adding `--ignore-blank-lines` or per-repo whitespace overrides.

## Decisions

### 1. Wire Contract & `DiffWhitespace` Mapping

Define a camelCase serde enum in `src-tauri/src/git/types/diff.rs` (re-exported from `git/types/mod.rs`):

```rust
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DiffWhitespace {
    #[default]
    None,
    Eol,
    Change,
    All,
}
```

Add `DiffWhitespace::apply(self, opts: &mut git2::DiffOptions)` in `src-tauri/src/git/status/diff.rs` (and accept `whitespace: DiffWhitespace` in `literal_file_options(file, whitespace)`):
- `None` → no flag
- `Eol` → `opts.ignore_whitespace_eol(true)`
- `Change` → `opts.ignore_whitespace_change(true)`
- `All` → `opts.ignore_whitespace(true)`

**Why an enum over booleans:** A closed 4-value enum prevents invalid flag combinations, matches `DiffLimit` / `DiffLayout` in `src-tauri/src/git/status/diff.rs`, and serializes directly to TypeScript `DiffWhitespace` (`"none" | "eol" | "change" | "all"`).

**Four-layer IPC lockstep + remote agent (`agent/dispatch.rs`):**
Every single-file diff command gains an optional trailing `whitespace: Option<DiffWhitespace>` parameter (defaulting to `DiffWhitespace::None` when omitted/`null`):
1. **Impl (`src-tauri/src/git/status/`):**
   - `working.rs` (`file_diff`) + `working/new_path.rs` (`renamed_diff` passes `whitespace` into its second pathspec diff so renamed files respect the filter)
   - `commit.rs` (`commit_file_diff`) + `stash.rs` (`stash_file_diff`)
   - `range.rs` (`diff_range_file`)
   - `compare.rs` (`compare_file_diff`, including its `renamed_diff` fallback)
   - `selection.rs` (`selection_diff_file`) → `selection/blob_diff.rs` (`file_diff`) & `selection/compose.rs` (`text_diff`)
   - `differences.rs` (`working_file_differences` / `head_to_worktree`)
2. **Commands + handler + remote dispatch:**
   - `src-tauri/src/commands/status.rs`: `file_diff`, `working_file_differences`, `commit_file_diff`, `diff_range_file`, `compare_file_diff`, `selection_diff_file` (already registered in `src-tauri/src/lib.rs`).
   - `src-tauri/src/agent/dispatch.rs`: update the matching 6 arms so remote SSH repositories forward `whitespace` identically; keep `registration_tests/` green.
3. **Types:**
   - `src-tauri/src/git/types/diff.rs` (`DiffWhitespace`).
4. **Frontend API (`src/lib/api/git/`):**
   - `src/lib/ui.ts` defines `DiffWhitespace` const object + union type (matching `SelectionViewMode` / `FileListView`) so `useUi`, `useRepo`, `wordDiff`, and `src/lib/api/git/status.ts` share one definition without feature-to-lib cycles.
   - `src/lib/api/git/status.ts`: add optional `whitespace?: DiffWhitespace` parameter to `fileDiff`, `workingFileDifferences`, `commitFileDiff`, `diffRangeFile`, `compareFileDiff`, and `selectionDiffFile`, sending `whitespace: whitespace ?? null`.

**Alternative considered:** Passing `whitespace` into `commit_files` / `compare_refs` / `selection_diff` as well. Rejected because hiding whitespace-only files from changed-file lists contradicts Git's actual delta set and breaks whole-file staging visibility.

### 2. Partial Staging & Include View Safety

- **Backend (`src-tauri/src/git/status/differences.rs`):** When `whitespace != DiffWhitespace::None`, `working_file_differences` renders `head_to_worktree` with `whitespace` applied (preserving `WholeFile` vs `Hunks` layout and fallback), skips `staged`/`unstaged` difference matching, and returns `differences: Vec::new()`. This ensures the backend never emits stageable/revertable line ranges derived from filtered hunks.
- **Frontend (`src/features/review/hunkActions.ts` & `ReviewWorkspace.tsx`):** Extend `hunkPatchUnavailableReason(file, whitespace)` (and `hunkStaging`) so any `whitespace !== DiffWhitespace.None` returns a localized reason (`review:hunkUnavailable.whitespaceIgnored`). Both `UnifiedDiff` and `SplitDiff` already disable hunk and line stage buttons with tooltips when `unavailableReason` / `lineUnavailable` is set.
- **Frontend Include view (`src/features/review/include-diff/includeDiffModel.ts` & `IncludeReview.tsx`):** Extend `wholeFileReason(diff, differences, whitespace)` so an active whitespace filter displays a clear banner explaining why per-difference checkboxes and revert controls are unavailable (even when `hunks` is non-empty), while whole-file staging in the inspector remains enabled.

### 3. Zustand Stores, Refetching & Cache Invalidation

- **UI store (`useUi`, `src/store/ui/review.ts` + `src/store/ui.ts`):** Add `diffWhitespace: DiffWhitespace` (default `DiffWhitespace.None`), `setDiffWhitespace`, and `sanitizeDiffWhitespace` right beside `diffMode` and `selectionView`. Include `"diffWhitespace"` in `persistedReview`. No new store or folder split is needed.
- **Repo store (`useRepo`, `src/store/repoSelection/viewMode.ts`):** Following the exact `setSelectionView` pattern in `viewMode.ts`, add `setDiffWhitespace(mode: DiffWhitespace)` which:
  1. Updates `useUi.getState().setDiffWhitespace(mode)` (no-op if unchanged).
  2. Refetches any currently open store-backed diff in place (preserving expanded `full` state where `truncated === false`):
     - `selectedFile` → re-runs the selected-file fetch (`reselectFile` or `loadFullFileDiff`), invalidating background reconciles via `invalidateFileDiffReconciles()`.
     - `compare.selectedPath` → re-runs `selectCompareFile(compare.selectedPath, full)`.
     - `fileHistory.selectedOid` → re-runs `selectFileHistoryCommit(fileHistory.selectedOid, fileHistory.selectedPath, full)`.
- **Stale-response guards:** Every store diff loader (`repoSelection/commits.ts`, `inspectFiles.ts`, `compare.ts`, `fileHistory.ts`, `repoFileDiff.ts`) captures `const whitespace = useUi.getState().diffWhitespace` before invoking IPC and checks `useUi.getState().diffWhitespace === whitespace` inside its `fresh()` / publish guard.
- **Component-local caches:**
  - `src/features/changes/changes-workspace/useWorkingTreeDiffs.ts`: reads `diffWhitespace` from `useUi`, keys entries as `${row.key}\0${whitespace}` (or includes `whitespace` in the `revalidate()` effect and thunk), and passes `whitespace` to `api.fileDiff(...)`. Including `whitespace` in `revalidate()` keeps expanded diffs visible without blanking while refetching.
  - `src/features/review/StackedReview.tsx`: reads `diffWhitespace` from `useUi`, passes it to `api.selectionDiffFile` / `api.diffRangeFile` / `api.commitFileDiff`, includes it in `stackedDiffKey` (or resets `useLazyDiffs` + `placeholderSizes` when `diffWhitespace` changes and replays the last viewport so visible files immediately refetch).
  - `src/features/review/include-diff/useFileDifferences.ts`: adds `whitespace` to its fetch effect and passes it to `api.workingFileDifferences`.

### 4. Shared Toolbar Control & Empty-Diff Messaging

- Create a focused reusable component `src/features/review/DiffWhitespaceSelect.tsx` wrapping `src/components/ui/Select.tsx` (compact toolbar height `h-7` / `h-8`, subtle active highlight when `mode !== DiffWhitespace.None`, localized labels for all 4 modes). It reads `diffWhitespace` from `useUi` and calls `useRepo((s) => s.setDiffWhitespace)` (or accepts controlled `value`/`onChange` props for easy unit testing).
- Mount `DiffWhitespaceSelect` in the local diff toolbars:
  - `ReviewHeader.tsx` (covers `ReviewWorkspace` single-file commit/selection/working diffs and `IncludeReview`; hidden for binary files and markdown rendered preview just like the `Unified | Split` toggle)
  - `ChangesWorkspace.tsx` (multi-file working-tree review header)
  - `StackedReview.tsx` (stacked commit/range/selection review header)
  - `InspectHeader.tsx` (shown when `mode === "compare" || mode === "history"`, hidden for `mode === "blame"`)
- Extend `emptyDiffNotice(status, whitespace)` in `src/features/review/diffRows.ts` so when `hunks.length === 0` and `whitespace !== DiffWhitespace.None` (and `status !== "R"`), it returns a dedicated localized notice (`review:diff.whitespaceOnlyHidden`, e.g. "Only whitespace changes — hidden by current filter"). Pass `whitespace` where `emptyDiffNotice` is rendered (`UnifiedDiff`, `SplitDiff`, `ReviewFileSection`, `StackedReviewList`, `DiffPane` when `diff.hunks.length === 0`, `IncludeReview`).

### 5. Whitespace-Aware Inline Word Diff

Extend `wordDiff(a, b, whitespace = DiffWhitespace.None)` in `src/lib/wordDiff.ts` and `wordMarks(hunks, whitespace = DiffWhitespace.None)` in `src/features/review/wordMarks.ts`:
- `None`: existing exact token LCS.
- `Eol`: strip trailing whitespace from `a` and `b` before tokenizing (`a.trimEnd()`, `b.trimEnd()`). Offsets remain exact prefixes of the original strings, so trailing whitespace is never highlighted.
- `Change`: trim trailing whitespace from both sides, then treat any two whitespace tokens (`isSpace(ta[i]) && isSpace(tb[j])`) as equal during LCS matching and backtracking.
- `All`: extract non-whitespace tokens with their original `[start, end)` character spans, run LCS on non-whitespace tokens only, and emit changed ranges for unkept non-whitespace tokens (merging adjacent unkept non-whitespace tokens only when not separated by a kept token, without marking leading/trailing/ignored whitespace).

### 6. File-Size Ceiling Plan (400-line limit)

Several touched files sit near the 400-line `bun run sizes` ceiling:
- `src/store/repoSelection/commits.ts` (387 lines): keep edits minimal (~4 lines to pass `whitespace` and check it in `fresh()`). Place `setDiffWhitespace` in `src/store/repoSelection/viewMode.ts` (56 lines).
- `src-tauri/src/git/status/working.rs` (369 lines): keep edits to ~5 lines by placing `DiffWhitespace` in `git/types/diff.rs` (79 lines) and `apply_whitespace` in `git/status/diff.rs` (333 lines).
- `src/features/review/StackedReview.tsx` (347 lines): isolate the dropdown UI in the new `src/features/review/DiffWhitespaceSelect.tsx` so `StackedReview.tsx` only grows by ~8 lines.

## Risks / Trade-offs

- **Old remote `gitlane-agent` binary mismatch** → If a user connects to a remote host running an older `gitlane-agent` before upgrading it, sending a new `whitespace` field could be rejected by strict deserialization. Mitigation: keep `whitespace` omitted/null when `DiffWhitespace.None` or ensure `agent/dispatch.rs` uses `#[serde(default)]` / optional field deserialization; note that GitLane already deploys matching agent versions on connect (`remote/ssh-repos`).
- **Stale hunk-staging attempt racing with a mode switch** → User clicks Stage Hunk right as `diffWhitespace` flips. Mitigation: the backend already validates `expectedHeader` + `expectedBody` against the real index/worktree diff (`changes/patch-staging`), so any stale or filtered write fails safely without modifying the index.
- **Empty diff in `DiffPane` (Compare / File History)** → `DiffPane.tsx` currently renders `VirtualUnifiedDiffBody` directly even if `diff.hunks` is empty (which renders blank rows). Mitigation: check `diff.hunks.length === 0` in `DiffPane.tsx` and render `<EmptyDiff title={emptyDiffNotice(diff.status, whitespace)} />` so Compare and File History show the same clear notice as `ReviewWorkspace`.
- **Localization parity across all locales** → Adding new keys in `src/locales/en/review.json` requires updating every shipped locale file so `chrome/localization` parity tests pass. Mitigation: add translated keys across all locale JSON files and verify with `bun run test`.
