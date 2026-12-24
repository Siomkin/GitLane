# Tasks

## 1. Index-lock check

- [x] 1.1 In `git/write/index_lock.rs`, take the `lsof` command as an argument of a small runner that calls `shell::run_output_with_timeout` with `GIT_PROBE_TIMEOUT` and `GIT_PROBE_MAX_OUTPUT`. Keep the exit-code match (0 open, 1 not open) and the "not installed" message; map a timeout to a "Can't tell whether a process still has the index lock open" error. Verify that the existing `index_lock` tests pass.
- [x] 1.2 Add Unix tests that drive the runner with stand-in commands: exit 0 means open, exit 1 means not open, a missing program gives the "not installed" message, and a sleeping command with a short timeout returns the "can't tell" error promptly. Verify with `cargo test index_lock`.

## 2. Hand-off message

- [x] 2.1 In `git/write/worktrees/handoff_move.rs`, add one helper that returns the "destination's own changes are also kept in a stash" sentence when `dest_stash` is set, and append it in both early returns of step 5. Leave the marker contents unchanged. Verify with a unit test of the helper for both cases.
- [x] 2.2 Add an end-to-end test in `git/write/tests/worktrees/handoff_dirty.rs`: the destination's branch ignores `x`, the destination has an ignored `x` and a dirty tracked file, and the source has an untracked `x`. Assert that the message names both stashes and that both are still listed. Verify that it fails without 2.1.
- [x] 2.3 Verify that the existing hand-off tests pass unchanged, including the destination-conflict carry and its Finish step, with `cargo test handoff`.

## 3. Integration checks

- [x] 3.1 From `src-tauri/`: `cargo fmt --all -- --check`, clippy with `-D warnings` and `cargo test` for both the desktop and the agent feature set pass; `bun run sizes` passes.
