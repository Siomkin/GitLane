# Design

## Context

See `proposal.md` for motivation. Today `git::conflicts::operation_status` maps `libgit2::RepositoryState` to `OperationKind` (`Merge`, `Rebase`, `CherryPick`, `Revert`), checks the GL-74 `gitlane-handoff` marker for `Carry`, and skips `conflict_files(&repo)` whenever `kind == OperationKind::None`. All per-file conflict read/write operations (`conflict_files`, `conflict_file`, `accept_conflict_side`, `resolve_conflict_file`, `mark_conflict_resolved`, `reconflict_file`) already operate purely on the git index (`index.conflicts()` / `git ls-files -u`) and work without a sequencer state.

## Engine & Architecture Choices

- **Read engine**: `libgit2` (`git::conflicts::operation_status` and `conflict_files(&repo)` via `repo.index()?.has_conflicts()`). Fast path on a clean repo is a single boolean check on the index with no iteration.
- **Write engine**: Real `git` CLI via existing `git::write::conflict_resolution` and `git::write::stashes` (unchanged). No new Tauri commands or `generate_handler!` entries are required.
- **IPC 4-layer lockstep** (existing `operation_status` / `continue_operation` / `abort_operation` / `skip_operation` commands; wire enum `OperationKind` gains `"unmerged"`):
  1. **Impl**: `src-tauri/src/git/conflicts/operation.rs`, `src-tauri/src/git/write/conflict_resolution.rs`, `src-tauri/src/git/write/branch_checkout.rs`.
  2. **Command + handler**: `src-tauri/src/commands/conflicts.rs` and `src-tauri/src/lib.rs` already accept/return `OperationKind` / `OperationStatus` — no signature or registration change needed.
  3. **Serde types**: `src-tauri/src/git/types/conflicts.rs` (`OperationKind::Unmerged` -> `"unmerged"`).
  4. **TS API & schema**: `src/lib/api/git/types/conflicts.ts` (`OperationKind`) and `src/lib/api/schemas/conflicts.ts` (`operationKindSchema`).
- **Zustand store**: Existing `useRepo` (`src/store/operation.ts` and `src/store/repoWriteActions/stashes.ts`). No new store and no folder-module split needed.
- **Dependencies**: None (no Tauri plugins or JS/Rust packages added).
- **Size ceiling**: Touched Rust files `conflict_resolution.rs` (329 lines) and `branch_checkout.rs` (363 lines) and TS file `conflictWorkspaceModel.ts` (275 lines) are in the look band; each change adds only 1–6 lines, staying well below the 400-line ceiling without needing a split.

## Goals / Non-Goals

**Goals:**
- Surface any non-sequencer unmerged index state as `OperationKind::Unmerged` in `operation_status()` so `ConflictWorkspace` opens with full per-file resolution support.
- Transition `applyStash` (apply, apply with index, pop) cleanly into `ConflictWorkspace` on conflict via `runMaybeConflict`.
- Keep `ConflictBanner` accurate for non-sequencer conflicts by omitting sequencer-only controls (`Abort`, `Skip`, `Continue`).

**Non-Goals:**
- No marker file in `.git/` for stash apply/pop, no auto-drop on conflicted `pop`, and no "Abort stash apply" action.
- No change to `OperationAdvisory` (`git am` / `bisect`) read-only behavior.

## Decisions

### 1. Index-driven `OperationKind::Unmerged` vs. marker-backed `Stash` operation
- **Chosen**: Index-driven `OperationKind::Unmerged` when `kind == OperationKind::None && advisory == OperationAdvisory::None` and `conflict_files(&repo)` is non-empty.
- **Rationale**: Covers in-app `stash apply` / `apply --index` / `pop` AND terminal-originated conflicts (`git stash apply`, `git apply -3`, `git checkout -m`) with zero marker lifecycle bugs or stale-marker cleanup. Matches real `git stash pop`, which intentionally preserves the stash when a conflict occurs.
- **Alternative rejected**: A GL-74-style marker for stash apply/pop. Would require managing stale markers, cannot cover terminal-created conflicts, and "Abort" would be unsafe when unrelated dirty edits existed before the stash was applied.

### 2. Preserve read-only advisory precedence (`git am` / `bisect`)
- **Chosen**: Only fall back to `OperationKind::Unmerged` when `advisory == OperationAdvisory::None`.
- **Rationale**: Existing tests and `OperationAdvisoryBanner` explicitly keep `git am` non-drivable and read-only so GitLane does not hijack an active mailbox session it cannot `--continue`/`--abort`.

### 3. Sequencer controls hidden in `ConflictBanner` for `unmerged`
- **Chosen**: Derive `hasSequencerControls = kind !== "unmerged"` (or omit Abort/Continue buttons when `kind === "unmerged"`) in `ConflictBanner.tsx`, and keep `continue_operation` / `abort_operation` / `skip_operation` rejecting `OperationKind::Unmerged` in Rust.
- **Rationale**: There is no git sequencer command to run after staging the last file; as soon as `index.has_conflicts()` becomes `false`, `operation_status()` returns `OperationKind::None` and `centerView` automatically exits `ConflictWorkspace`.

### 4. `applyStash` uses `runMaybeConflict`
- **Chosen**: Switch `applyStash` in `src/store/repoWriteActions/stashes.ts` from `runOp` to `runMaybeConflict`.
- **Rationale**: `git stash apply` / `pop` exits with status 1 on conflict. `runMaybeConflict` refreshes the repo and, if `get().operation` is now active, treats the conflict as the expected outcome rather than throwing a raw git error toast. Non-conflict failures (e.g. corrupt stash, missing oid, index lock) still reject and toast as errors because no operation becomes active.

### 5. Remote checkout guard copy for `OperationKind::Unmerged`
- **Chosen**: In `src-tauri/src/git/write/branch_checkout.rs`, when `status.kind == OperationKind::Unmerged`, return a clear message ("Cannot check out a remote branch while unresolved conflicts remain. Resolve them first.") instead of "while a unmerged operation is in progress. Finish or abort it first."
- **Rationale**: Keeps the safety guard active (git refuses checkout with unmerged entries) without confusing grammar or referencing a non-existent Abort action.

## Risks / Trade-offs

- **Staging the last conflicted file exits immediately**: Unlike merge/rebase/carry (which stay in `ConflictWorkspace` until Continue is clicked), staging the final unmerged file immediately clears `index.has_conflicts()` and closes `ConflictWorkspace`. Mitigation: the resolved file appears right away in `STAGED` in the Changes view where the user can inspect or unstage it.
- **Extra `index.has_conflicts()` call on clean repos**: `operation_status()` now opens the index when `kind == None && advisory == None`. Mitigation: `libgit2`'s `index.has_conflicts()` is a lightweight in-memory check over the already-loaded index (no tree/blob IO) and returns immediately when false.
