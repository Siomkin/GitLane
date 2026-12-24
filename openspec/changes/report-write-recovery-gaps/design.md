# Design

## Context

See proposal.md for the motivation. Two small, unrelated fixes on the git CLI write path. No IPC layer, store, dependency or read-engine change.

## Goals / Non-Goals

**Goals:** reuse the existing timed runner; tell the user where their work is.

**Non-Goals:** new recovery behaviour. No stash is applied, dropped or recorded differently.

## Decisions

**Use `shell::run_output_with_timeout` for `lsof`, not `output_within`.** `lsof` exits 1 when no process has the file open, which is the normal answer for a stranded lock. `output_within` returns `None` for any non-zero exit, so with it every stranded lock would read as "cannot tell" and could never be removed. `run_output_with_timeout` returns the full `Output`, so the existing exit-code match stays. Reuse `GIT_PROBE_TIMEOUT` and `GIT_PROBE_MAX_OUTPUT`. Keep the "`lsof` is not installed" message by matching `TimedOutputError::Launch` with `NotFound`.

**Do not add the destination's stash to the carry marker.** Finishing a carry drops every stash the marker lists. The destination's changes have not been applied when the source step fails, so listing them would delete the only copy. The message is the whole fix.

**One helper for the wording.** Both early returns append the same sentence when the destination's stash exists, so they cannot drift.

## Risks / Trade-offs

- [`lsof` legitimately takes more than 5 seconds on a very busy machine] → The lock is kept and the user can retry. That is the existing behaviour for a slow `ps`.
- [The conflicting variant is hard to produce, because the source's stash is re-applied at the commit it was taken from] → Test the wording helper directly and the failing variant end to end.
