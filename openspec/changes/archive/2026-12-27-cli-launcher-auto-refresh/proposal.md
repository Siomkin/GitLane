# Proposal

## Why

When a release changes the script behind the `gitlane` command, Settings shows "Update available" until the
user presses Update. The script belongs to GitLane and the user has nothing to decide, so the badge is noise,
and anyone who never opens Settings misses the fix the new script carries.

## What Changes

- At startup GitLane rewrites its own launcher when it already starts this copy of the app and only its
  contents are outdated.
- Update stays in Settings for a launcher that starts another copy of GitLane, or when the rewrite fails.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `platform/cli-open`: adds the startup refresh of an outdated launcher.

## Impact

- Rust only: `cli_launcher/mod.rs` and the startup worker in `lib.rs`. It reuses the existing status and
  install code. No new command, IPC type, dependency, string or setting.

## Non-goals

- Repointing a launcher at a different copy of GitLane: with two copies installed, each start would take it over.
- Installing the launcher for users who have not asked for it.
