# Proposal

- **Issue**: GitHub #759 (no Jira `GL-xx` key)
- **Processes touched**: Rust backend, IPC wire types (`OperationKind`), React/Zustand frontend

## Why

When `git stash apply`, `git stash apply --index`, or `git stash pop` (or any non-sequencer command such as `git apply -3` or `git checkout -m`) stops with merge conflicts, Git leaves unmerged entries in the index (stages 1/2/3) without creating a sequencer state file (`MERGE_HEAD`, `REBASE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`).

Because `operation_status()` assumes conflicts only exist inside an active sequencer operation or a GL-74 worktree-handoff carry, it returns `OperationKind::None` with an empty conflict list. `ConflictWorkspace` never opens, `applyStash` fails with a raw git error toast via `runOp` instead of transitioning via `runMaybeConflict`, and `WorkingInspector` renders the conflicted paths as read-only rows (`onSelect={() => {}}`, no context menu) with copy pointing to a conflict view the user cannot open.

## What Changes

- **Detect unmerged index entries without a sequencer**: Extend `OperationKind` with `Unmerged` (`"unmerged"`). When `repo.state()` is clean, no carry marker is live, and no read-only advisory (`git am` / `bisect`) is active, `operation_status()` checks `conflict_files(&repo)` and reports `OperationKind::Unmerged` whenever unmerged index entries exist.
- **Route stash apply/pop through `runMaybeConflict`**: Update `applyStash` in `src/store/repoWriteActions/stashes.ts` to use `runMaybeConflict` (matching merge/rebase/cherry-pick/revert) so a conflicting stash apply/pop refreshes and opens `ConflictWorkspace` instead of toasting a raw git error.
- **Non-sequencer banner in `ConflictWorkspace`**: Update `ConflictBanner` so `kind === "unmerged"` hides sequencer-only controls (`Abort`, `Skip`, `Continue`) and displays conflict resolution progress; resolving and staging the last conflicted path clears the index conflicts and automatically returns the user to the normal workspace.
- **Guard remote checkout while unmerged**: Reuse `branch_checkout`'s existing active-operation guard so checkout still refuses while unmerged index entries exist, with accurate copy for `"unmerged"`.
- **Localization**: Add `"unmerged"` operation strings across all 6 locale bundles (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conflicts/resolution`: Extend conflict detection and resolution workspace behavior to cover non-sequencer unmerged index conflicts (such as stash apply/pop, `git apply -3`, and `git checkout -m`).

## Non-goals

- Tracking in-app stash apply/pop with a custom `.git/` marker file or automatically dropping a stash after resolving a conflicted `stash pop` (standard `git stash pop` keeps the stash on conflict as a safety net).
- Adding an in-app "Abort stash apply" action (unlike merge/rebase, Git has no `stash --abort`, and the working tree may have held unrelated uncommitted edits before the stash was applied).
- Changing read-only advisory handling for `git am` or `git bisect` (those remain read-only advisories via `OperationAdvisoryBanner`).
- Redesigning `WorkingInspector`'s read-only `CONFLICTS` fallback list (it remains as the fallback for read-only advisories like `git am`).

## Risks (Secrets / Auth / IPC)

- **Secrets & auth**: None. This change touches only local index conflict reads, local git conflict-resolution commands, and frontend conflict UI; no credentials, tokens, or auth flows are involved.
- **IPC**: Extends the existing `OperationKind` enum with one new wire variant (`"unmerged"`) across `src-tauri/src/git/types/conflicts.rs`, `src/lib/api/git/types/conflicts.ts`, `src/lib/api/schemas/conflicts.ts`, and `src/store/operation.ts`. No new Tauri commands or handler registrations are added.

## Existing Patterns to Follow

- Follow `OperationKind::Carry` in `src-tauri/src/git/conflicts/operation.rs`, `src-tauri/src/git/types/conflicts.rs`, and `src-tauri/src/git/write/conflict_resolution.rs` for adding a non-sequencer `OperationKind` variant (`subcommand() -> None`, `can_skip: false`).
- Follow `merge` / `rebase` / `cherryPick` in `src/store/repoWriteActions/` using `runMaybeConflict` from `src/store/repoWriteActions/shared.ts`.

## Impact

- Rust: `src-tauri/src/git/types/conflicts.rs`, `src-tauri/src/git/conflicts/operation.rs`, `src-tauri/src/git/write/conflict_resolution.rs`, `src-tauri/src/git/write/branch_checkout.rs`, and Rust unit/integration tests.
- Frontend: `src/lib/api/git/types/conflicts.ts`, `src/lib/api/schemas/conflicts.ts`, `src/store/operation.ts`, `src/store/repoWriteActions/stashes.ts`, `src/features/conflicts/ConflictBanner.tsx`, `src/features/conflicts/conflict-workspace/conflictWorkspaceModel.ts`, i18n locale files (`conflicts.json` and `errors.json`), and Vitest tests.
