# Proposal

## Why

Two recovery paths in the write layer leave the user stuck or uninformed:

- **Index-lock check can hang.** Before removing a stranded `index.lock`, `git/write/index_lock.rs` runs `lsof` with no time limit, while holding the repository's write lock. If `lsof` hangs (it can on an unresponsive network mount), every later index write in that repository waits. The `ps` and `tasklist` checks in the same file already have a limit.
- **Hand-off hides a stash.** When a branch hand-off sets aside the destination's own changes and then cannot re-apply the *source's* changes, `git/write/worktrees/handoff_move.rs` returns early. The destination's changes stay in a stash that the result message does not mention.

Found in a backend review. The git behaviour behind the second was reproduced in a scratch repository: an untracked file that already exists makes `git stash apply` fail with no unmerged entries and both stashes left behind. There is no GitHub issue. This change touches **Rust only**.

## What Changes

- The open-file check on `index.lock` gets the same 5-second limit as the process check. A timeout counts as "cannot tell", so the lock is kept.
- A hand-off that stops at the source's changes says that the destination's own changes are also kept in a stash.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `history/write-ops`: the index-lock requirement covers the open-file check and bounds both checks; a new requirement covers what an incomplete hand-off reports.

## Non-goals

- Re-applying the destination's changes automatically after the source's failed to apply.
- Changing which stashes the carry marker lists, or what Finish and Abort do.
- Time limits on other subprocesses, or replacing `lsof`.
- Changes to the hand-off dialog. It already shows the backend's result message.

## Impact

- **Rust:** `git/write/index_lock.rs`, `git/write/worktrees/handoff_move.rs`, and their tests.
- **IPC, secrets, auth:** no change. Both commands keep their signatures and return types.
