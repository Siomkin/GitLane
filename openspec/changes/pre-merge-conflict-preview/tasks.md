# Tasks

## 1. Rust Implementation
- [x] 1.1 Add `MergeConflictPreview` and `MergePreviewFile` serde types in `src-tauri/src/git/types/preview.rs` and re-export from `src-tauri/src/git/types.rs`.
- [x] 1.2 Implement `preview_merge_conflicts` in `src-tauri/src/git/write/merge_preview.rs` using `git merge-tree --write-tree --name-only --no-messages -z`, `libgit2` tree blob marker counting, a 200-file cap with `truncated`, Git < 2.38 graceful fallback, and bounded `(repo, ours_oid, theirs_oid)` cache.
- [x] 1.3 Declare `pub mod merge_preview` in `src-tauri/src/git/write.rs` and add the response bound to `docs/rules/architecture-rules-rust.md` §1a.

## 2. IPC Command, Registration & Remote Dispatch
- [x] 2.1 Add `#[cfg_attr(feature = "desktop", tauri::command)] pub async fn preview_merge_conflicts` in `src-tauri/src/commands/branches.rs` using `blocking(...)`.
- [x] 2.2 Register `commands::branches::preview_merge_conflicts` in `src-tauri/src/lib.rs` `tauri::generate_handler!`.
- [x] 2.3 Add `preview_merge_conflicts` to `src-tauri/src/agent/dispatch.rs` for remote SSH support.

## 3. TypeScript API & Validation
- [x] 3.1 Add `mergeConflictPreviewSchema` in `src/lib/api/schemas/preview.ts` and export inferred types from `src/lib/api/git/types/preview.ts`.
- [x] 3.2 Add `previewMergeConflicts` wrapper in `src/lib/api/git/branches.ts` using `parse()`.

## 4. UI Integration
- [x] 4.1 Create `useMergeConflictPreview` hook with request-sequence/cancellation safety.
- [x] 4.2 Add `MergeConflictPreviewPanel.tsx` and inline conflict/clean badge to the drag-and-drop merge `DropActionRow` in `src/components/chrome/overlays/menus/action-menu/`.
- [x] 4.3 Add `PrBaseDriftBadge.tsx` with expandable conflicting-file list and "Merge & resolve" trigger in `src/features/pull-requests/header/`.
- [x] 4.4 Add localization strings for preview badges, region counts, and unavailable fallback in `src/lib/i18n/locales/`.

## 5. Tests & Verification
- [x] 5.1 Add Rust tests in `src-tauri/src/git/write/tests/merge_preview.rs` covering clean merge, multi-hunk conflicts, binary/delete-modify conflicts, flag-like ref rejection, the file cap, and cache hit behavior.
- [x] 5.2 Add Vitest tests for `useMergeConflictPreview`, `MergeConflictPreviewPanel`, and `PrBaseDriftBadge` (mocking `invoke` inline).
- [x] 5.3 Run `(cd src-tauri && cargo check && cargo fmt --all -- --check && cargo clippy --all-targets --all-features -- -D warnings && cargo clippy --lib --bins --no-default-features --features agent -- -D warnings && cargo test)`.
- [x] 5.4 Run `bun check && bun run lint && bun run test:coverage && bun run coverage && bun run sizes && bun run cycles && bun run build`.
- [x] 5.5 Exercise the new IPC command live in `bun run tauri dev` on a fixture repo with both clean and conflicting branches.
