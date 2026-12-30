# Proposal

## Why

The Checks tab and the toolbar dot always say a Gitea or Forgejo pull request has no checks, even when the
server shows finished CI runs. GitLane never reads them for these two providers.

## What Changes

- GitLane reads the statuses of the pull request's head commit, which include Gitea and Forgejo Actions jobs.
- A refused read is reported as an error instead of "no checks".

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forge/gitea`: pull requests show their CI checks.

## Impact

- Rust: the Gitea provider implements the existing `pr_checks` operation. No new command, IPC type, dependency,
  secret or frontend change.

## Non-goals

- Checks for GitLab and Bitbucket, which still show none.
