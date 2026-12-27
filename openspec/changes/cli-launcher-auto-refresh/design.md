# Design

## Context

`status` already separates the two reasons for `needsUpdate`: `usable` stays true when the launcher starts this
executable and only its text differs.

## Decisions

**1. Refresh only when `needsUpdate` and `usable`.** An unmanaged file is `conflict` and a missing launcher is
`notInstalled`, so neither is touched. *Alternative:* compare the script without reporting `needsUpdate`.
Rejected: users would keep an outdated script and miss its fixes.

**2. On Windows, also require the launcher directory in the saved user `PATH`.** Install adds a missing entry,
which would undo a user's own removal without asking. The process `PATH` is not enough: after an update GitLane
restarts with the one it had before the removal.

**3. Run on the startup worker that resolves the login-shell `PATH`.** The status check reads that value, so
this adds no wait on the main thread. The existing launcher lock orders it against Settings.

## Risks / Trade-offs

- [The launcher directory is not writable] → The error is logged and Update stays in Settings.
