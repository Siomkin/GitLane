# Tasks

## 1. Rust Types & Conflict Detection

- [x] 1.1 Add `OperationKind::Unmerged` (`"unmerged"`, `subcommand() -> None`) in `src-tauri/src/git/types/conflicts.rs` and update serialization/parsing tests in `src-tauri/src/git/conflicts/operation.rs` and `src-tauri/src/git/write/conflict_resolution.rs`; verify with `(cd src-tauri && cargo test operation_status_serializes_to_the_wire_words operation_kind_parses_the_wire_words)`.
- [x] 1.2 Update `operation_status()` in `src-tauri/src/git/conflicts/operation.rs` so when `kind == OperationKind::None && advisory == OperationAdvisory::None`, it calls `conflict_files(&repo)?` and sets `kind = OperationKind::Unmerged` if non-empty; add Rust tests in `src-tauri/src/git/conflicts/tests.rs` covering stash-apply text + modify/delete conflicts, clean repo (`None`), and `git am` advisory precedence, and verify with `(cd src-tauri && cargo test git::conflicts)`.
- [x] 1.3 Update `skip_operation()` in `src-tauri/src/git/write/conflict_resolution.rs` and `ensure_no_operation_in_progress()` in `src-tauri/src/git/write/branch_checkout.rs` to handle `OperationKind::Unmerged` cleanly (rejecting continue/abort/skip and giving clear unresolved-conflicts checkout guard copy); add/update unit tests and verify with `(cd src-tauri && cargo test git::write::conflict_resolution git::write::tests::conflicts)`.

## 2. TypeScript API, Schema & Store

- [x] 2.1 Add `"unmerged"` to `OperationKind` in `src/lib/api/git/types/conflicts.ts` and `operationKindSchema` in `src/lib/api/schemas/conflicts.ts`; verify with `bun check`.
- [x] 2.2 Register `"unmerged"` in `ACTIVE_OPERATION_KINDS` and `operationLabel` in `src/store/operation.ts`, and add test cases in `src/store/operation.test.ts` verifying `mergeOperationStatus` activates on `"unmerged"` and returns `null` once `kind` flips back to `"none"`; verify with `bun run test src/store/operation.test.ts`.
- [x] 2.3 Switch `applyStash` in `src/store/repoWriteActions/stashes.ts` from `runOp` to `runMaybeConflict`, and add a test in `src/store/repoWriteActions/guards.test.ts` verifying a conflicting `applyStash` transitions cleanly when `operation` becomes active while non-conflict errors still reject; verify with `bun run test src/store/repoWriteActions/guards.test.ts`.

## 3. Conflict UI & Localization

- [x] 3.1 Update `ConflictBanner.tsx` to omit the `Abort`, `Skip`, and `Continue` buttons when `kind === "unmerged"` while keeping the conflict status and unresolved file count visible; add/update component tests and verify with `bun run test src/features/conflicts`.
- [x] 3.2 Review `sideLabels()` in `src/features/conflicts/conflict-workspace/conflictWorkspaceModel.ts` for `"unmerged"` (current branch as ours, incoming/stashed changes as theirs) and add a unit test in `conflictWorkspaceModel.test.ts`; verify with `bun run test src/features/conflicts/conflict-workspace/conflictWorkspaceModel.test.ts`.
- [x] 3.3 Add `"unmerged"` operation labels and banner copy to `conflicts.json` and `errors.json` across all 6 locale directories (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`); verify i18n parity tests pass with `bun run test src/lib/i18n`.

## 4. Integration & Definition-of-Done Verification

- [x] 4.1 Run all Rust quality gates: `(cd src-tauri && cargo check && cargo fmt --all -- --check && cargo clippy --all-targets --all-features -- -D warnings && cargo clippy --all-targets --no-default-features --features agent -- -D warnings && cargo test)`.
- [x] 4.2 Run all frontend quality gates: `bun check && bun run lint && bun run test:coverage && bun run coverage && bun run sizes && bun run cycles && bun run build`.
- [x] 4.3 Exercise end-to-end in `bun run tauri dev` on a repo with a conflicting `stash apply` (both text `UU` and modify/delete `DU` conflicts): confirm `ConflictWorkspace` opens without a raw error toast, `ConflictBanner` hides Abort/Skip/Continue, both files can be resolved and staged, and staging the last file automatically returns to the normal Changes view.
