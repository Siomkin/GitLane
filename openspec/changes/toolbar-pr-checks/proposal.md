# Proposal

## Why

The toolbar shows the current branch's open pull request, but not whether its checks passed. Finding out means
opening the PRs view, the pull request and its Checks tab. The PR page also turns grey as soon as one check is
skipped, so a healthy pull request does not look healthy.

## What Changes

- A status dot beside the pull request number in the toolbar: green for passed, amber for running, red for failed,
  and grey when there is no result to show.
- Clicking the dot shows how many checks failed, are running, passed or were skipped, or why there is no result.
  From there the user can open the Checks tab, or the pull request on its provider.
- Running checks fade in and out in the toolbar, its popover and the Checks tab.
- Passed checks with some skipped now count as passed, in the toolbar and on the PR page.

## Capabilities

### New Capabilities

- `pull-requests/checks`: how GitLane summarises a pull request's checks and shows them in the toolbar.

### Modified Capabilities

None.

## Impact

- Frontend only: a new toolbar component, the shared check summary, and three new strings in all seven locales. It
  reuses the existing checks request and cache; no new command, IPC type or dependency.
- One more provider request per minute while the current branch has an open pull request.

## Non-goals

- Reading checks from GitLab, Bitbucket or Gitea, which GitLane does not do yet. They show the grey dot.
- Re-running or fixing checks, merging when ready, or notifications.
