# Tasks

## 1. Rust Implementation
- [ ] 1.1 Add `MergeConflictPreview` and `MergePreviewFile` serde types in `src-tauri/src/git/types/preview.rs` and re-export from `src-tauri/src/git/types.rs`.
- [ ] 1.2 Implement `preview_merge_conflicts` in `src-tauri/src/git/read/merge_preview.rs` using `git merge-tree --write-tree --name-only -z`, `libgit2` tree blob marker counting, Git < 2.38 graceful fallback, and bounded `(repo, ours_oid, theirs_oid)` cache.
- [ ] 1.3 Export `preview_merge_conflicts` from `src-tauri/src/git/read.rs`.

## 2. IPC Command, Registration & Remote Dispatch
- [ ] 2.1 Add `#[cfg_attr(feature = "desktop", tauri::command)] pub async fn preview_merge_conflicts` in `src-tauri/src/commands/branches.rs` using `blocking(...)`.
- [ ] 2.2 Register `commands::branches::preview_merge_conflicts` in `src-tauri/src/lib.rs` `tauri::generate_handler!`.
- [ ] 2.3 Add `preview_merge_conflicts` to `src-tauri/src/agent/dispatch.rs` for remote SSH support.

## 3. TypeScript API & Validation
- [ ] 3.1 Add `mergeConflictPreviewSchema` in `src/lib/api/schemas/preview.ts` and export inferred types from `src/lib/api/git/types/preview.ts`.
- [ ] 3.2 Add `previewMergeConflicts` wrapper in `src/lib/api/git/branches.ts` using `parse()`.

## 4. UI Integration
- [ ] 4.1 Create `useMergeConflictPreview` hook with request-sequence/cancellation safety.
- [ ] 4.2 Add `MergeConflictPreviewPanel.tsx` and inline conflict/clean badge to the drag-and-drop merge `DropActionRow` in `src/components/chrome/overlays/menus/action-menu/`.
- [ ] 4.3 Add `PrBaseDriftBadge.tsx` with expandable conflicting-file list and "Merge & resolve" trigger in `src/features/pull-requests/header/`.
- [ ] 4.4 Add localization strings for preview badges, region counts, and unavailable fallback in `src/i18n/locales/`.

## 5. Tests & Verification
- [ ] 5.1 Add Rust unit tests in `src-tauri/src/git/read/merge_preview.rs` covering clean merge, multi-hunk conflicts, binary/delete-modify conflicts, flag-like ref rejection, and cache hit behavior.
- [ ] 5.2 Add Vitest tests for `useMergeConflictPreview`, `MergeConflictPreviewPanel`, and `PrBaseDriftBadge` (mocking `invoke` inline).
- [ ] 5.3 Run `(cd src-tauri && cargo check && cargo fmt --all -- --check && cargo clippy --all-targets --all-features -- -D warnings && cargo clippy --all-targets --no-default-features --features agent -- -D warnings && cargo test)`.
- [ ] 5.4 Run `bun check && bun run lint && bun run test:coverage && bun run coverage && bun run sizes && bun run cycles && bun run build`.
- [ ] 5.5 Exercise the new IPC command live in `bun run tauri dev` on a fixture repo with both clean and conflicting branches.
