# Design: Pre-Merge Conflict Preview

## Engine Choice

- **Git CLI (read-only dry-run):** Shell out to `git merge-tree --write-tree --name-only --no-messages -z <ours_oid> <theirs_oid>` via the existing audited `run_git_stdout_raw_allow_exit_codes` helper inside `blocking(move || …)`. Do not use `libgit2` merge-tree because real `git` honors merge attributes and `ort` rename detection the way the real merge does.
- Resolve `<ours>` and `<theirs>` to full commit OIDs first (via `git2::Repository::revparse_single` or `git rev-parse --verify`).
- Exit code `0` means clean merge (`conflicts: []`). Exit code `1` means conflicts; parse the NUL-delimited stdout (`<tree_oid>\0<path1>\0<path2>\0`), then read each conflicted blob from `<tree_oid>:<path>` via `libgit2` (opening `git2::Repository` once inside the blocking closure) to count opening markers labelled with `<ours_oid>`. The label check skips markers already committed in the file and works with any `conflict-marker-size`. Any other exit status (Git < 2.38 unknown option, unrelated histories) returns `available: false`.
- Attributes come from the merge target via `git --attr-source=<ours_oid>`, not from whatever worktree is open. Git before 2.41 lacks the flag, so there the preview is available only while the target is checked out.
- Every transport is refused (`GIT_ALLOW_PROTOCOL=none`), so a partial clone reports an unavailable preview instead of downloading blobs.
- The preview is unavailable when any custom merge driver (`merge.<name>.driver`) is configured, because a driver is an arbitrary command that may write to the worktree, or when `branch.<target>.mergeOptions` sets a strategy, which `merge-tree` does not read.
- `merge-tree` writes the merged objects, unreferenced, to the object database; the watcher already treats object-only writes as no change, and `git gc` collects them.
- **Bound:** at most 200 conflicted paths are returned, with `truncated` set when more exist.
- **Caching:** Small bounded in-memory cache (16 entries) keyed by `(canonical_repo_path, ours_oid, theirs_oid)` inside the impl module; commit OIDs are immutable. Unavailable results are not cached, and driver and merge-option config is read before the cache. Editing `info/attributes` or other merge config while an entry is cached can leave it out of date until it is evicted.

## Four-Layer IPC Contract + Remote Classification

1. **Impl:** `src-tauri/src/git/write/merge_preview.rs` (the `git` runners are private to the write layer, which already owns read-shaped commands such as `list_stashes`), taking `path: &str`, `ours: &str`, `theirs: &str`, returning `Result<MergeConflictPreview, String>`.
2. **Command + registration:** `preview_merge_conflicts` (`async fn` wrapping `blocking(...)`, `#[cfg_attr(feature = "desktop", tauri::command)]`) in `src-tauri/src/commands/branches.rs` + registered in `tauri::generate_handler!` in `src-tauri/src/lib.rs`.
3. **Types:** `MergeConflictPreview` (`available: bool`, `oursOid: String`, `theirsOid: String`, `behindCount: usize`, `conflicts: Vec<MergePreviewFile>`, `truncated: bool`) and `MergePreviewFile` (`path: String`, `regions: usize`) in `src-tauri/src/git/types/preview.rs` (camelCase serde, re-exported from `types.rs`).
4. **TS API + schema:** Zod schema in `src/lib/api/schemas/preview.ts`, type export in `src/lib/api/git/types/preview.ts`, and `previewMergeConflicts(path, ours, theirs)` in `src/lib/api/git/branches.ts` validated via `parse()`.
5. **Remote classification:** Add `preview_merge_conflicts` to `src-tauri/src/agent/dispatch.rs` so remote SSH tabs run the dry-run on the server.

## Frontend Architecture & Stores

- **No new Zustand store:** Keep request state local to a focused hook `useMergeConflictPreview(repoPath, ours, theirs)` in `src/hooks/` with cancellation/stale-request guards (matching existing `useActionMenu` / preview dialog patterns).
- **UI integration:**
  - Extend `src/components/chrome/overlays/menus/action-menu/` with a small `MergeConflictPreviewPanel.tsx` rendered below the merge `DropActionRow` when a branch-on-branch drop opens the menu.
  - Extend `src/features/pull-requests/header/` with `PrBaseDriftBadge.tsx` displaying commits-behind and expandable conflict preview when the local repo has both refs and the local PR branch is at the PR's head commit (`headOid`, reported by every forge; abbreviated on Bitbucket). A shared branch name alone could be a fork's, and an outdated local branch would report conflicts the PR already resolved. The base is the PR remote's tracking ref when present, else the local branch (`prBaseMerge.ts`).
  - Share the pill and file list from `src/components/chrome/merge-preview/`. The menu's file list starts collapsed so the rows below do not move under the pointer.
- **Size ceiling:** Keep new files under 180 lines; avoid growing `ActionMenu.tsx` or `PrHeader.tsx` past 250 lines by extracting the preview subcomponents and hook.

## Dependencies & Security

- Checked `docs/tauri-plugin-decisions.md`: zero new crates, JS packages, Tauri plugins, capabilities, or CSP entries required.
- Pass `--` / verified commit OIDs only to `git merge-tree` so ref names starting with `-` can never be interpreted as flags.
