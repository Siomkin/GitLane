# Tasks

## 1. Rust Backend & IPC (`whole_file` support)

- [ ] 1.1 Move `DiffLayout` and `WHOLE_FILE_CONTEXT` into `src-tauri/src/git/status/diff.rs` and add `whole_file: bool` to `FileDiff` in `src-tauri/src/git/types/diff.rs`; verify `cargo test` passes for `git::status::differences`.
- [ ] 1.2 Thread `layout: DiffLayout` (with 20,000-line fallback to 3-line hunks) through `file_diff`, `commit_file_diff`, `compare_file_diff`, and `selection_diff_file` under `src-tauri/src/git/status/`, and add Rust unit tests covering whole-file output and >20k-line fallback.
- [ ] 1.3 Wire optional `whole_file: Option<bool>` across all 4 IPC layers (`src-tauri/src/commands/status.rs`, `src-tauri/src/agent/dispatch.rs`, `src/lib/api/git/*.ts`, `src/lib/api/schemas/diff.ts`) and verify `registration_tests` (`cargo test`) and TS API tests pass.

## 2. Store & ReviewHeader Toggle

- [ ] 2.1 Add persisted `diffWholeFile: boolean` (default `false`), `setDiffWholeFile`, and `sanitizeDiffWholeFile` to `src/store/ui/review.ts` and `src/store/ui.ts`, and verify persistence/sanitization in unit tests.
- [ ] 2.2 Add the `Changes | Full file` segmented control to `src/features/review/ReviewHeader.tsx` (hidden for binary files and Markdown preview), remove the duplicate `Whole file` button from `IncludeReview.tsx`, add localized strings in `src/lib/i18n/locales/*/review.json`, and verify in `ReviewWorkspace.test.tsx` and `IncludeReview.test.tsx`.
- [ ] 2.3 Pass `diffWholeFile` in `fetchSelectedFileDiff` (`src/store/repoSelection/commits.ts`), `reconcileFileDiff` (`src/store/repoFileDiff.ts`), and `IncludeReview`; hide `@@` hunk headers, dim `ctx` lines in `DiffBody.tsx` / `SplitDiff.tsx`, and show the fallback/staging-mode notice banners when active.

## 3. Stepped Context Expansion in `Changes` Mode

- [ ] 3.1 Create `src/features/review/contextExpand.ts` (gap calculation with `EXPAND_STEP = 20`, `SHOW_ALL_THRESHOLD = 40`, directional slice expansion) and `src/features/review/ContextFoldRow.tsx`, with unit tests covering small gaps (`Show all`), large gaps (`↓ Show 20` / `↑ Show 20`), and repeated expansions.
- [ ] 3.2 Integrate `ContextFoldRow` into `UnifiedDiff.tsx` and `SplitDiff.tsx` in `Changes` mode without shifting hunk indices used by staging, and verify scroll-anchored expansion and staging index integrity in frontend tests.

## 4. Verification

- [ ] 4.1 Run `bun check`, `bun run lint`, `bun run test`, `bun run sizes`, `bun run cycles`, `bun run build`, and in `src-tauri/`: `cargo check`, `cargo fmt --all -- --check`, `cargo clippy --all-targets --all-features -- -D warnings`, `cargo clippy --all-targets --no-default-features --features agent -- -D warnings`, and `cargo test`.
- [ ] 4.2 Exercise `Changes | Full file`, stepped 20-line expansion, and >20k fallback live in `bun run tauri dev` (both light and dark themes).
