# Design: Pre-Merge Conflict Preview

## Engine Choice

- **Git CLI (read-only dry-run):** Shell out to `git merge-tree --write-tree --name-only -z <ours_oid> <theirs_oid>` via the existing audited `run_git` helper inside `blocking(move || …)`. Do not use `libgit2` merge-tree because real `git` honors `.gitattributes` merge drivers and `ort` rename detection identically to the real merge.
- Resolve `<ours>` and `<theirs>` to full commit OIDs first (via `git2::Repository::revparse_single` or `git rev-parse --verify`).
- Exit code `0` means clean merge (`conflicts: []`). Exit code `1` means conflicts; parse the NUL-delimited stdout (`<tree_oid>\0<path1>\0<path2>\0\0<messages>`), then read each conflicted blob from `<tree_oid>:<path>` via `libgit2` (opening `git2::Repository` once inside the blocking closure) to count lines starting with `<<<<<<< `. Any other exit status (e.g., Git < 2.38 unknown option) returns `available: false`.
- **Caching:** Small bounded in-memory cache (16 entries) keyed by `(canonical_repo_path, ours_oid, theirs_oid)` inside the impl module; commit OIDs are immutable, so entries never go stale.

## Four-Layer IPC Contract + Remote Classification

1. **Impl:** `src-tauri/src/git/read/merge_preview.rs` (new submodule re-exported from `src-tauri/src/git/read.rs`), taking `path: &str`, `ours: &str`, `theirs: &str`, returning `Result<MergeConflictPreview, String>`.
2. **Command + registration:** `preview_merge_conflicts` (`async fn` wrapping `blocking(...)`, `#[cfg_attr(feature = "desktop", tauri::command)]`) in `src-tauri/src/commands/branches.rs` + registered in `tauri::generate_handler!` in `src-tauri/src/lib.rs`.
3. **Types:** `MergeConflictPreview` (`available: bool`, `oursOid: String`, `theirsOid: String`, `behindCount: usize`, `conflicts: Vec<MergePreviewFile>`) and `MergePreviewFile` (`path: String`, `regions: usize`) in `src-tauri/src/git/types/preview.rs` (camelCase serde, re-exported from `types.rs`).
4. **TS API + schema:** Zod schema in `src/lib/api/schemas/preview.ts`, type export in `src/lib/api/git/types/preview.ts`, and `previewMergeConflicts(path, ours, theirs)` in `src/lib/api/git/branches.ts` validated via `parse()`.
5. **Remote classification:** Add `preview_merge_conflicts` to `src-tauri/src/agent/dispatch.rs` so remote SSH tabs run the dry-run on the server.

## Frontend Architecture & Stores

- **No new Zustand store:** Keep request state local to a focused hook `useMergeConflictPreview(repoPath, ours, theirs)` with cancellation/stale-request guards (matching existing `useActionMenu` / preview dialog patterns).
- **UI integration:**
  - Extend `src/components/chrome/overlays/menus/action-menu/` with a small `MergeConflictPreviewPanel.tsx` rendered below the merge `DropActionRow` when a branch-on-branch drop opens the menu.
  - Extend `src/features/pull-requests/header/` with `PrBaseDriftBadge.tsx` displaying commits-behind and expandable conflict preview when the local repo has both refs.
- **Size ceiling:** Keep new files under 180 lines; avoid growing `ActionMenu.tsx` or `PrHeader.tsx` past 250 lines by extracting the preview subcomponents and hook.

## Dependencies & Security

- Checked `docs/tauri-plugin-decisions.md`: zero new crates, JS packages, Tauri plugins, capabilities, or CSP entries required.
- Pass `--` / verified commit OIDs only to `git merge-tree` so ref names starting with `-` can never be interpreted as flags.
