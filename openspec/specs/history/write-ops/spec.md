## Purpose

Lets a user rebase a remote-tracking feature onto a local base without moving that base, then publish the rewritten local branch to its upstream with a leased force-push when the histories have diverged.

## Requirements

### Requirement: Rebase of a remote-tracking feature onto a different local base moves the feature

When the user rebases a remote-tracking ref onto a local branch that is not that ref’s local counterpart, GitLane MUST replay the feature’s local counterpart onto the local base. GitLane MUST NOT move the local base onto the remote-tracking ref. If the local counterpart does not exist, GitLane MUST create and check it out from that remote-tracking ref (same as an explicit remote checkout) before the rebase. The confirmation MUST name the local counterpart as the branch that moves and the local base as the onto target, including a checkout prerequisite when HEAD is not already that counterpart. Cancelling the confirmation MUST leave every ref unchanged.

A remote-tracking ref’s local counterpart is the local branch with the same branch name under that remote (the branch an explicit “checkout this remote ref” would create). Dropping or targeting a remote-tracking ref onto its own counterpart is not this requirement.

#### Scenario: Drop a remote feature onto develop rebases the feature
- **WHEN** the user drops remote-tracking `origin/feature` onto local `develop` and confirms rebase
- **THEN** local `feature` exists (created from `origin/feature` if it was missing), `feature` has been replayed onto `develop`, and `develop` still points at the same commit as before the rebase

#### Scenario: Confirmation names the moving feature, not the base
- **WHEN** the user chooses rebase after dropping `origin/feature` onto `develop` while HEAD is `develop`
- **THEN** the confirmation states that `feature` will be checked out and rebased onto `develop`, and it does not state that `develop` will be rebased onto `origin/feature`

#### Scenario: Inverse rebase is not the only rebase offered
- **WHEN** the user drops `origin/feature` onto local `develop`
- **THEN** the rebase action offered is replaying `feature` onto `develop`, and there is no rebase action whose only effect would be moving `develop` onto `origin/feature`

#### Scenario: Cancelled rebase leaves the base and the remote untouched
- **WHEN** the user drops `origin/feature` onto `develop` and cancels the rebase confirmation
- **THEN** `develop`, `origin/feature`, and any existing local `feature` still point at the same commits as before

#### Scenario: Existing local counterpart is the rebase source
- **WHEN** local `feature` already exists and the user confirms rebase of `origin/feature` onto `develop`
- **THEN** GitLane rebases that local `feature` onto `develop` and does not create a second local branch

### Requirement: Updating a local branch from its own remote counterpart still moves the local branch

When the user rebases a remote-tracking ref onto the local branch that is its counterpart (or rebases that local branch onto its upstream remote-tracking ref), GitLane MUST move the local branch onto the remote-tracking commit. That local branch MUST be the one that moves.

#### Scenario: Drop origin/feature onto local feature updates the local branch
- **WHEN** the user drops `origin/feature` onto local `feature` and confirms rebase
- **THEN** local `feature` is replayed onto `origin/feature` and no other local branch is moved

#### Scenario: Drop a local branch onto a remote-tracking ref still moves the local branch
- **WHEN** the user drops local `feature` onto `origin/develop` and confirms rebase
- **THEN** `feature` is replayed onto `origin/develop` and the remote-tracking ref is unchanged

### Requirement: Local-to-local rebase keeps the dragged branch as the actor

When both the drag source and the drop target are local branches, GitLane MUST rebase the dragged branch onto the drop target. The drop target MUST NOT be rebased onto the dragged branch by that action.

#### Scenario: Drag feature onto develop rebases feature
- **WHEN** the user drops local `feature` onto local `develop` and confirms rebase
- **THEN** `feature` is replayed onto `develop` and `develop` still points at the same commit as before the rebase

### Requirement: A diverged rewritten branch can be published with force-with-lease from the push chrome

When the current local branch has an upstream, is diverged, and is not covered by the mismatched-upstream namesake publish rule, GitLane MUST offer leased force-push (`--force-with-lease`: preview, confirm, push) in the push chrome and keep regular Push disabled. GitLane MUST NOT force-push without confirmation and MUST abort if the remote moved. Branch-menu force-push MAY remain outside that rule and MUST be hidden when covered by it.

#### Scenario: Action bar offers force-push when the current branch is diverged
- **WHEN** the current branch tracks an upstream not covered by the mismatched-upstream namesake publish rule and is diverged from it (ahead and behind)
- **THEN** regular Push is disabled and a Force push control is enabled in the same push chrome

#### Scenario: Confirmed force-push updates the remote feature after a rebase
- **WHEN** the user has rebased local `feature` onto `develop` so it is diverged from `origin/feature`, and they confirm Force push
- **THEN** GitLane force-pushes `feature` with `--force-with-lease` and the graph no longer shows a stale `origin/feature` at the pre-rebase commit

#### Scenario: Force-push is not automatic after rebase
- **WHEN** a rebase of a published branch completes and the branch is now diverged from its upstream
- **THEN** GitLane does not push until the user confirms Force push

#### Scenario: Lease aborts when the remote moved
- **WHEN** the user confirms Force push and the upstream commit no longer matches the lease captured at preview
- **THEN** the remote branch is not overwritten and the user is told the lease failed

### Requirement: Squash selected commits on another local branch
GitLane SHALL allow squashing at least two contiguous, unpublished, single-parent commits on another local branch without checking it out. The replacement SHALL preserve the selected range's final tree and parent; descendants above the range SHALL retain their trees and order. Only the chosen branch SHALL move. HEAD, the current branch tip, index, working files, and current ORIG_HEAD SHALL remain unchanged.

#### Scenario: Two commits on a sibling branch
- **WHEN** main is checked out with staged, unstaged, and untracked work and the user squashes two adjacent tip commits on feature
- **THEN** feature contains one replacement commit for the selection and main and all uncommitted work remain unchanged

#### Scenario: Range below the other branch tip
- **WHEN** an eligible selected range ends below the target tip
- **THEN** descendants are replayed in order and the target's final tree is unchanged

#### Scenario: Several eligible branches
- **WHEN** the selection is not eligible on the current branch but is eligible on multiple local branches
- **THEN** the menu offers explicitly named branch actions and the prompt names the branch that will move

#### Scenario: Cancel the prompt
- **WHEN** the user cancels the squash message prompt
- **THEN** no repository mutation occurs

### Requirement: Other-branch squash validates its target before mutation
The operation MUST reject stale, deleted, symbolic, or checked-out targets, published rewritten spans, merges, roots, or noncontiguous ranges. It MUST preserve existing current-branch squash behavior and record successful target moves in that branch's reflog. The prompt MUST disclose that commit hooks do not run for this rewrite.

#### Scenario: Target changes while entering the message
- **WHEN** the target branch moves or is deleted after the prompt opens
- **THEN** squash fails with a refresh instruction without moving any branch

#### Scenario: Target checked out in a linked worktree
- **WHEN** the selected target is checked out in another worktree
- **THEN** squash refuses to rewrite it and leaves both worktrees unchanged

#### Scenario: Unsafe range
- **WHEN** the rewritten span includes published commits or a merge, or the selection is noncontiguous or includes a root
- **THEN** squash is unavailable or rejected without moving refs

### Requirement: A committed message is the message the user wrote

The commit message GitLane composes from the user's summary and description MUST be recorded as
written. The user's message-cleanup configuration MUST NOT drop, reorder, or promote any line of it.

#### Scenario: The summary begins with a comment character

- **WHEN** the user's configuration strips comment lines from commit messages and the user commits a
  summary beginning with `#` together with a description
- **THEN** the resulting commit's subject is the summary the user typed
- **AND** the description follows it unchanged

#### Scenario: A description line begins with a comment character

- **WHEN** a description contains a line beginning with the configured comment character
- **THEN** that line is present in the committed message

### Requirement: HEAD is identified unambiguously

GitLane MUST determine the checked-out branch by its full reference name. A tag, remote-tracking ref,
or other reference sharing the branch's name MUST NOT change the identification, and MUST NOT cause
an operation guarded by the current branch to be refused.

#### Scenario: A tag shares the checked-out branch's name

- **WHEN** the checked-out branch is `latest` and a tag named `latest` also exists
- **THEN** committing, stashing, squashing, pulling, and resetting all proceed
- **AND** none of them reports that HEAD changed

#### Scenario: HEAD is detached

- **WHEN** HEAD is detached
- **THEN** GitLane reports no current branch rather than an ambiguous name

### Requirement: A merged branch can be deleted after its remote counterpart is gone

Deleting a branch without forcing MUST succeed whenever git itself would allow it. When a branch has
a configured upstream that no longer exists, the merged check MUST fall back to HEAD, which is what
git does.

#### Scenario: The upstream branch was deleted after the pull request merged

- **WHEN** a branch was pushed with an upstream, merged, its remote counterpart deleted, and the
  remote pruned, and the user deletes the branch without forcing
- **THEN** the branch is deleted
- **AND** GitLane does not claim the branch is unmerged with respect to a reference that no longer
  exists

#### Scenario: The branch is genuinely unmerged

- **WHEN** a branch holds commits that are on no other reference and the user deletes it without
  forcing
- **THEN** GitLane refuses and offers a force delete

### Requirement: A new branch does not inherit an upstream it was merely started from

When a branch is created from a remote-tracking ref whose name differs from the new branch's, the new
branch MUST NOT be configured to track that ref. This MUST hold however the start point is spelled
and whichever operation creates the branch, because the configured upstream is what a later push
uses as its destination.

#### Scenario: A feature branch is created from a differently-named remote base

- **WHEN** the user creates a branch `feat` starting from the remote base `develop`, whether by
  spelling the start point in full or in its short form
- **THEN** `feat` has no configured upstream
- **AND** pushing `feat` publishes it under its own name rather than updating the base

#### Scenario: A feature branch is created together with a new worktree

- **WHEN** the user creates a worktree and a new branch in one action, starting from a
  differently-named remote base
- **THEN** the new branch has no configured upstream
- **AND** pushing from that worktree publishes the new branch rather than updating the base

#### Scenario: A branch is created from its own same-named remote counterpart

- **WHEN** the user creates a branch `topic` starting from the remote `topic`
- **THEN** the branch tracks that remote counterpart, as git does by default

### Requirement: A batch cherry-pick or revert never silently drops commits

When the user applies several commits in one action, GitLane MUST either apply all of them or report
exactly which ones were not applied. A conflict part-way through MUST NOT leave the remainder
unapplied and unreported.

#### Scenario: A selection mixes merge and non-merge commits

- **WHEN** the user selects a mixture of merge and non-merge commits to cherry-pick or revert
- **THEN** GitLane refuses the batch and explains that merges must be applied on their own

#### Scenario: A conflict stops a multi-commit batch

- **WHEN** a batch of non-merge commits conflicts part-way through and the user resolves and continues
- **THEN** the remaining commits are applied, or GitLane names the commits it did not apply
- **AND** GitLane never reports the batch as fully applied when it was not

### Requirement: The reset preview describes only a reset that can run

The reset confirmation SHALL be built from the same mode parsing as the reset write. An unknown mode MUST be refused at preview time. It MUST NOT be previewed as a different mode.

#### Scenario: Unknown reset mode
- **WHEN** a reset preview is requested with mode `"keep"`
- **THEN** the preview fails with a validation error and no "Reset mixed" confirmation is shown

### Requirement: Conflicts and stale leases are never labelled as hook rejections

A write that stops on a merge conflict or a stale lease SHALL be reported as that, even when
a file or branch name in git's output contains a hook name such as `pre-commit` or `husky`.

#### Scenario: Conflict in a pre-commit config file
- **WHEN** a merge stops with `CONFLICT (content): Merge conflict in .pre-commit-config.yaml`
- **THEN** the conflict workspace opens and no "blocked by a Git hook" message is shown

#### Scenario: Stale lease on a hook-named branch
- **WHEN** the leased branch is `feature/pre-push-hook` and it moved since the preview
- **THEN** the error is a stale lease, and the refresh prompt is offered

### Requirement: Deleting a remote branch that is already gone succeeds

Deleting a branch on a remote SHALL succeed when the remote no longer has that branch, and
SHALL remove the stale remote-tracking ref, matching remote tag deletion.

#### Scenario: Forge auto-deleted the head branch after a merge
- **WHEN** the user deletes `origin/feature` from the graph and the server no longer has `feature`
- **THEN** the delete reports that the branch was not on the remote, and `origin/feature` disappears from the graph without a fetch

### Requirement: One remote's credential failure does not stop the others from fetching

A fetch of several remotes SHALL fetch every remote whose credential resolves, and report
the remote whose credential failed as that remote's failure.

#### Scenario: Bound account signed out on one remote
- **WHEN** `origin` is bound to a signed-out gh account and `upstream` is unbound
- **THEN** `upstream` is fetched, and the result names `origin` as failed with an authentication reason

### Requirement: Restoring a symlink compares the link itself

Deciding whether a worktree path differs from a commit SHALL compare a symlink's link
text, and SHALL never follow the link.

#### Scenario: Unchanged symlink
- **WHEN** the user restores a symlink that matches the commit
- **THEN** no "discard local changes" confirmation is shown

#### Scenario: Link to a device file
- **WHEN** a worktree symlink points at `/dev/zero`
- **THEN** the check finishes immediately without reading the target

### Requirement: The local repository is never a remote for branch deletion

A remote branch deletion SHALL refuse git's `.` pseudo-remote, so it can never delete a
local branch around the local branch-deletion guards.

#### Scenario: Malformed request
- **WHEN** a remote branch deletion names remote `.`
- **THEN** it fails and the local branch still exists

### Requirement: Write-error recovery acts on the repository that failed

A failed write's error toast SHALL bind its retry and index-lock recovery to the repository where the write ran. If that repository is no longer the open one, recovery MUST NOT inspect, remove locks in, or re-run the write against a different repository.

#### Scenario: Repo switch while a stage is in flight
- **WHEN** a stage in repo A fails with `indexLock` after the user has switched to repo B
- **THEN** "Remove lock & retry" never touches B's `.git/index.lock`, and it does not stage anything in B

### Requirement: The conflict list names the deleting side in terms of the running operation

For a modify/delete conflict, the conflict file list SHALL use the same operation-aware side names as the conflict editor. During a rebase or carry, where git's ours/theirs are reversed from the user's point of view, the list MUST NOT say the user deleted a file that upstream deleted.

#### Scenario: Upstream deleted a file during a rebase
- **WHEN** a rebase stops on a modify/delete conflict where the commit being rebased onto deleted the file
- **THEN** the list row and the editor both attribute the deletion to the rebased-onto side

### Requirement: Remote-branch checkout switches once, onto the final commit

When the user checks out a remote-tracking ref whose local counterpart exists and is not checked out, GitLane SHALL bring the local branch up to the remote tip before switching to it. The working tree SHALL change once, directly to the final commit, so the repository's `post-checkout` hook runs once and `post-merge` does not run. The rules that decide whether the update is allowed (fast-forward, equivalent sibling, diverged) are unchanged.

#### Scenario: Local counterpart is behind the remote
- **WHEN** the local `develop` is an ancestor of `origin/develop`, `develop` is not checked out, and the user checks out `origin/develop`
- **THEN** `develop` points at the `origin/develop` commit and is checked out
- **AND** `post-checkout` ran exactly once, with the `origin/develop` commit as its new HEAD
- **AND** `post-merge` did not run

#### Scenario: Local counterpart already matches or is ahead
- **WHEN** the local `develop` equals `origin/develop` or is ahead of it, and the user checks out `origin/develop`
- **THEN** `develop` is checked out at its own tip without moving
- **AND** `post-checkout` ran exactly once

#### Scenario: Equivalent sibling commit
- **WHEN** the local tip and the remote tip have the same parents and the same tree, and the user checks out the remote ref
- **THEN** the local branch points at the remote commit and is checked out with a single switch

#### Scenario: Diverged branch is refused before anything moves
- **WHEN** the local counterpart has diverged from the remote-tracking ref
- **THEN** the checkout is refused, and HEAD, the working tree, and the local branch are all unchanged

### Requirement: Updating the checked-out branch from its remote does not re-check it out

When the user checks out a remote-tracking ref whose local counterpart is already the current branch, GitLane SHALL update the branch in place and SHALL NOT switch to it again. A fast-forward fires `post-merge` once, and `post-checkout` does not run.

#### Scenario: Current branch is behind the remote
- **WHEN** `develop` is checked out and behind `origin/develop`, and the user checks out `origin/develop`
- **THEN** `develop` is fast-forwarded to `origin/develop`
- **AND** `post-merge` ran once and `post-checkout` did not run

#### Scenario: Current branch already matches the remote
- **WHEN** `develop` is checked out at the `origin/develop` commit, and the user checks out `origin/develop`
- **THEN** nothing changes and no checkout or merge hook runs

### Requirement: A refused switch leaves HEAD where it was

If the final switch of a remote-branch checkout is refused (for example, local changes would be overwritten), HEAD and the working tree MUST stay on the commit they were on before the action. GitLane MUST NOT leave HEAD on the local counterpart's previous, stale tip. The local counterpart, which was not checked out, MAY already have been moved to the remote tip.

#### Scenario: Dirty file conflicts with the remote tip
- **WHEN** the user is on `feature` with an uncommitted change to a file that differs between `feature` and `origin/develop`, the local `develop` is behind, and the user checks out `origin/develop`
- **THEN** the checkout fails with git's error naming the file
- **AND** HEAD is still `feature` and the uncommitted change is intact

### Requirement: Remote-branch checkout refuses a branch held by another worktree before moving it

When another worktree of the repository holds the local counterpart, a remote-branch checkout run against a different worktree MUST be refused before any ref, index, or working tree changes. A worktree holds a branch when its HEAD is on it (even if its directory is missing), or when a rebase or bisect paused there was started from it. A checkout routed to the worktree that holds the branch follows the current-branch rule.

#### Scenario: Branch is checked out elsewhere
- **WHEN** `develop` is checked out in a linked worktree, and a remote-branch checkout of `origin/develop` runs against the main worktree
- **THEN** it fails, and `develop`, the linked worktree, and the main worktree are all unchanged

#### Scenario: Holding worktree's directory is missing
- **WHEN** `develop` is checked out in a linked worktree whose directory has been deleted or is on an unmounted volume, and a remote-branch checkout of `origin/develop` runs against the main worktree
- **THEN** it fails and `develop` is unchanged

#### Scenario: Branch is being rebased or bisected elsewhere
- **WHEN** a linked worktree is paused in a rebase or bisect started from `develop`, so its HEAD is detached, and a remote-branch checkout of `origin/develop` runs against the main worktree
- **THEN** it fails, naming the rebase or bisect, and `develop` is unchanged

#### Scenario: Fast-forwarding a branch being rebased elsewhere
- **WHEN** the user fast-forwards `develop` directly while a linked worktree is paused in a rebase of it
- **THEN** the fast-forward is refused and `develop` is unchanged

### Requirement: A slow checkout shows a progress indicator

If a branch, remote-branch, or detached checkout has not finished within a short delay, GitLane SHALL show a progress card naming the target. The checkout runs from the user's request until the history shows the result, covering the worktree check, git, and the refresh afterwards. The card SHALL disappear when the checkout finishes, fails, hands off to a dialog, or posts its hook output; a checkout that finishes within the delay SHALL show no card.

#### Scenario: Checkout blocked by a slow hook
- **WHEN** the user double-clicks the `origin/develop` ref pill and the repository's `post-checkout` hook takes 10 seconds
- **THEN** a progress card reading "Checking out develop…" is visible while the hook runs
- **AND** the card is gone once the checkout returns and the history has refreshed

#### Scenario: Slow refresh after a fast git checkout
- **WHEN** git switches branches immediately but reloading the history afterwards takes 3 seconds
- **THEN** the progress card stays visible until the refreshed history is shown

#### Scenario: Fast checkout
- **WHEN** a checkout, including its refresh, completes within the delay
- **THEN** no progress card appears

#### Scenario: Hook output replaces the progress card
- **WHEN** git returns with hook output while the history is still refreshing
- **THEN** the "Checked out develop" output card appears and the "Checking out develop…" card is gone, so the two never show together

### Requirement: The ref being checked out shows that it is pending

From the user's checkout request until it finishes, fails, or hands off to a dialog, the ref pill the user acted on SHALL show a pending indicator in place of its icon, marked busy for assistive technology, whichever way the checkout was started. The indicator SHALL appear immediately and only in the repository where the checkout runs.

#### Scenario: Double-clicking a remote ref
- **WHEN** the user double-clicks the `origin/develop` pill
- **THEN** the `origin/develop` pill shows a spinner at once
- **AND** the spinner is gone when `develop` is shown as checked out

#### Scenario: Checkout fails
- **WHEN** a checkout of `feature/x` is refused because of local changes
- **THEN** the `feature/x` pill stops showing the spinner and the error toast appears

#### Scenario: Branch is held by another worktree
- **WHEN** the checkout opens the "Branch is in another worktree" dialog
- **THEN** the pill stops showing the spinner while the dialog is open

#### Scenario: Switching tabs mid-checkout
- **WHEN** the user switches to another repository tab while a checkout is running in the first
- **THEN** no pill in the second repository shows a spinner

#### Scenario: Ref pill combined with its remote
- **WHEN** `develop` and `origin/develop` are drawn as one combined pill and either is being checked out
- **THEN** the combined pill shows the spinner

#### Scenario: Tag and branch with the same name
- **WHEN** the repository has a tag and a local branch both named `v1.0`, and `v1.0` is checked out
- **THEN** only the branch pill shows the spinner, because git switches to the branch

### Requirement: A second checkout is refused while one runs

While a checkout is pending in a working tree, no other checkout (creating and checking out a branch included), merge, rebase, or reset SHALL run git there, and nothing chained after it SHALL run. A repeated double-click on the pill being checked out SHALL be dropped silently; any other refused request SHALL say which checkout is still running. Other working trees are unaffected.

#### Scenario: Repeated double-click
- **WHEN** the user double-clicks `origin/develop` and double-clicks it again before the first checkout finishes
- **THEN** git's checkout runs once

#### Scenario: Different ref while one is pending
- **WHEN** a checkout of `develop` is pending and the user double-clicks `main`
- **THEN** an error says a checkout of `develop` is already running, git does not run for `main`, and `develop`'s checkout completes as normal

#### Scenario: Creating a branch while a checkout runs
- **WHEN** a checkout is pending and the user creates a new branch, which checks it out
- **THEN** an error says a checkout is already running, and the branch is neither created nor checked out

#### Scenario: Merge while a checkout runs
- **WHEN** a checkout is pending and the user picks Merge, Rebase, or Reset from the drag-and-drop menu
- **THEN** an error says a checkout is already running, and git does not run

#### Scenario: Updating a branch held by another worktree
- **WHEN** a remote-branch checkout advances `develop` inside the linked worktree that has it checked out
- **THEN** a checkout started from that worktree's own tab before it finishes is refused as well

#### Scenario: Menu action that checks out first
- **WHEN** a checkout is pending and the user picks a drag-and-drop action that checks out a remote branch and then rebases
- **THEN** an error says a checkout is already running, and neither the checkout nor the rebase runs

### Requirement: Checkout output from hooks is shown to the user

After a successful checkout, GitLane SHALL show the output git produced besides its own switch messages, such as hook output or warnings, in a notification that names the checked-out target. Long output SHALL keep its first and last lines, with the middle marked as omitted. A successful checkout with no such output SHALL show no extra notification. A failed checkout SHALL keep showing git's full error output, including hook output, secret-redacted as all git output is.

#### Scenario: Hook prints output
- **WHEN** the `post-checkout` hook prints `[php-switch] containers up for PHP 8.4` and the checkout succeeds
- **THEN** a notification titled with the checked-out branch shows that line

#### Scenario: No hook output
- **WHEN** the repository has no checkout hooks and the checkout succeeds
- **THEN** the graph updates and no output notification is shown

#### Scenario: Very long hook output
- **WHEN** a `post-checkout` hook prints hundreds of lines and the checkout succeeds
- **THEN** the notification shows the first and last lines of the output, with a line saying how many lines in between were omitted

#### Scenario: Leaving a detached HEAD with unreachable commits
- **WHEN** HEAD is detached on a commit no branch reaches, and the user checks out a branch
- **THEN** the notification shows git's warning that commits are being left behind

#### Scenario: Hook output secret redaction
- **WHEN** hook output contains a token-shaped secret
- **THEN** the notification shows it redacted, exactly as an error toast would

### Requirement: A live git process keeps the index lock from being removed

GitLane MUST NOT remove `index.lock` while a non-daemon `git` process is running, even when the lock is old and no process has it open. If this cannot be determined, the lock MUST be treated as live. Checking for open handles and for running processes MUST each be time-limited, and a check that runs out of time MUST count as undetermined.

#### Scenario: A pre-commit hook is running

- **WHEN** a `git commit -a` in a terminal is running a pre-commit hook that outlasts the staleness threshold and the user chooses to remove the lock in GitLane
- **THEN** the lock is left in place and the user is told a git process is still running

#### Scenario: A genuinely stranded lock

- **WHEN** an old `index.lock` exists, no process has it open, and no git process is running
- **THEN** the lock can be removed and the operation retried

#### Scenario: The process check fails

- **WHEN** the running-process check cannot complete
- **THEN** the lock is left in place

#### Scenario: The open-file check hangs

- **WHEN** the check for processes holding the lock open does not finish within its time limit
- **THEN** the check is stopped, the lock is left in place, and the user is told that GitLane could not tell whether it is in use
- **AND** later writes in that repository are not blocked by the check

### Requirement: A branch held by an operation in progress is not deleted or rewritten

Deleting a local branch and squashing on another local branch MUST be refused when any worktree has that branch checked out, being rebased, or being bisected.

#### Scenario: Deleting a branch paused in a rebase

- **WHEN** a branch is paused in a rebase conflict, so its worktree's HEAD is detached, and the user deletes the branch
- **THEN** the deletion is refused with a message naming the rebase and the worktree, and the rebase can still continue

#### Scenario: Squashing a branch being bisected

- **WHEN** a branch is the starting point of a bisect in a worktree and the user squashes commits on it from elsewhere
- **THEN** the squash is refused and the branch is unchanged

### Requirement: A pull integrates only the commit fetched for the requested ref

A pull MUST fast-forward to the commit recorded for the requested remote ref when its fetch completed, and MUST fail without moving the branch when that record is absent.

#### Scenario: A tag fetch lands between fetch and merge

- **WHEN** another process writes `FETCH_HEAD` with tag entries while a pull is between its fetch and its merge
- **THEN** the branch is not fast-forwarded to a tag commit

#### Scenario: The requested ref is not recorded

- **WHEN** `FETCH_HEAD` has no entry for the requested ref after the fetch
- **THEN** the pull fails with an error and the branch does not move

### Requirement: A merge integrates exactly the commit that was validated

A merge MUST integrate the commit the user confirmed, even if the source ref moves afterwards. The generated merge message MUST be the one git would generate for that source.

#### Scenario: The source ref moves after validation

- **WHEN** a remote-tracking source advances after GitLane validates it and before the merge runs
- **THEN** the merge commit's second parent is the validated commit

#### Scenario: Merge subject and merge.log

- **WHEN** the user merges a branch named `feature` with `merge.log` enabled
- **THEN** the subject is `Merge branch 'feature'` and the body contains the log exactly once

#### Scenario: Merging a raw commit

- **WHEN** the user merges a commit that is not a branch tip by its commit id
- **THEN** the subject is `Merge commit '<id>'`

### Requirement: A ref being written shows that it is pending

While a branch delete, rename, push, publish or force-push, or a tag delete or push, runs, each affected ref pill SHALL show a pending indicator in place of its icon, marked busy for assistive technology. It SHALL show from the request until the write finishes or fails, only in that repository. A pending ref write SHALL NOT cause a checkout to be refused.

#### Scenario: Deleting a branch on the remote
- **WHEN** the user confirms "Delete feature/x on remote"
- **THEN** the `origin/feature/x` pill shows a spinner as soon as the confirm dialog closes
- **AND** the pill is gone once the delete finishes and the graph refreshes

#### Scenario: Deleting a local branch and its remote counterpart
- **WHEN** the user deletes `feature/x` with "Also delete origin/feature/x" ticked
- **THEN** both the `feature/x` and the `origin/feature/x` pills show a spinner until the delete finishes

#### Scenario: Closing the delete dialog mid-run
- **WHEN** the user closes the branch delete dialog while the delete still runs
- **THEN** the `feature/x` pill keeps showing the spinner until the delete finishes or fails

#### Scenario: The write fails
- **WHEN** pushing `feature/x` from its menu fails with an authentication error
- **THEN** the `feature/x` pill stops showing the spinner and the error notification appears

#### Scenario: Deleting a tag on the remote
- **WHEN** the user deletes tag `v1.2` from local and `origin`
- **THEN** the `v1.2` tag pill shows a spinner until both deletes finish

#### Scenario: Combined local and remote pill
- **WHEN** `feature/x` and `origin/feature/x` are drawn as one combined pill and either ref is being written
- **THEN** the combined pill shows the spinner

#### Scenario: Switching tabs mid-write
- **WHEN** the user switches to another repository tab while a push runs in the first
- **THEN** no pill in the second repository shows a spinner

#### Scenario: Checking out while a push runs
- **WHEN** a push of `feature/x` is running and the user double-clicks the `main` pill
- **THEN** the checkout of `main` starts and is not refused because of the push

### Requirement: The branch-and-worktree delete dialog closes itself on success

When "Delete ‹branch› & worktree" succeeds, the dialog SHALL show every step as done and then close itself after a short pause, in the same way as the branch delete dialog. It SHALL NOT switch to a separate success screen. A failure SHALL keep the dialog open with the failure's explanation and a Close button.

#### Scenario: Routine success
- **WHEN** the user deletes `feature/x` and its worktree and both steps succeed
- **THEN** the dialog ticks off its rows and closes itself without showing a "Deleted feature/x" screen

#### Scenario: Failure
- **WHEN** removing the worktree fails
- **THEN** the dialog stays open, shows why, and offers a Close button

### Requirement: A delete that succeeds with a caveat still reports it

When the branch delete dialog or the branch-and-worktree delete dialog closes itself after a delete that succeeded but reported a caveat, the caveat SHALL be shown as a warning notification. One example is local branch settings that could not be removed. A routine success SHALL stay silent.

#### Scenario: Branch settings left behind
- **WHEN** deleting `feature/x` succeeds but its local branch settings could not be removed
- **THEN** the dialog closes itself and a warning notification states that the settings were not removed and why

#### Scenario: Routine success
- **WHEN** deleting `feature/x` succeeds with nothing to report
- **THEN** the dialog closes itself and no notification appears

### Requirement: A result screen that stays open can be closed with a button

A step dialog that stays open after it finishes SHALL offer a Close button. Examples are a detached-worktree removal with a partial failure and a finished hand-off. A detached-worktree removal in which every worktree was removed SHALL close itself after a short pause, like the delete dialogs.

#### Scenario: Partial failure removing detached worktrees
- **WHEN** two of three detached worktrees are removed and one fails
- **THEN** the dialog stays open with the per-row results and a Close button

#### Scenario: All detached worktrees removed
- **WHEN** every selected detached worktree is removed
- **THEN** the dialog ticks off its rows and closes itself

#### Scenario: Hand-off finished
- **WHEN** a hand-off finishes and the dialog shows where the work went
- **THEN** the dialog offers a Close button

### Requirement: A failed remote-branch checkout retry reports its real cause

When checking out a remote-tracking ref retries moving the local branch, because the remote ref moved after the first attempt, and that retry fails, GitLane SHALL report the underlying git error together with the retry context, with secrets redacted. The error SHALL still ask the user to refresh and try again.

#### Scenario: Retry fails for a reason other than the remote moving
- **WHEN** the user checks out `origin/develop`, the first update of the local `develop` fails, `origin/develop` moved in the meantime, and the retry fails because the `develop` ref cannot be updated (for example, its lock file is held)
- **THEN** the checkout is refused, and HEAD and the working tree are unchanged
- **AND** the error names the underlying git failure, not only that `origin/develop` changed
- **AND** the error asks the user to refresh and try again

#### Scenario: Error text never carries a credential
- **WHEN** a retry failure's git output contains a credential, such as a token embedded in a remote URL
- **THEN** the reported error shows the redacted form, not the credential

### Requirement: The branch delete confirmation can also delete the remote counterpart

When a local branch can be deleted on its own and its upstream is a remote-tracking
branch that exists, the delete confirmation SHALL offer a checkbox that also deletes
that remote branch.

The checkbox SHALL name the remote branch and SHALL start unticked. Confirming with it
unticked SHALL delete only the local branch, exactly as before.

#### Scenario: Merged branch with a live upstream
- **WHEN** the user chooses `Delete feature` on local branch `feature`, which tracks
  `origin/feature`, and `origin/feature` exists
- **THEN** the confirmation shows an unticked "Also delete `origin/feature` on the
  remote" checkbox
- **AND** the Danger zone has no additional delete row

#### Scenario: Box ticked, both deleted
- **WHEN** the user ticks the box and confirms, and the remote and local deletes both
  succeed
- **THEN** `feature` and `origin/feature` disappear from the graph
- **AND** one message reports that both were deleted

#### Scenario: Box left unticked
- **WHEN** the user confirms without ticking the box
- **THEN** only `feature` is deleted and `origin/feature` is untouched

### Requirement: Ticking the remote checkbox states the shared consequence

While the remote checkbox is ticked, the dialog SHALL state that the remote delete
affects everyone using that remote and cannot be undone in GitLane, together with the
remote branch's own preview. The confirm button SHALL say that both branches will be
deleted. If the remote branch cannot be previewed, the checkbox SHALL NOT be offered.

#### Scenario: Box ticked
- **WHEN** the user ticks "Also delete `origin/feature` on the remote"
- **THEN** a warning names `origin` and says the delete affects everyone using it
- **AND** the confirm button reads `Delete both`

#### Scenario: Box unticked again
- **WHEN** the user unticks the box
- **THEN** the warning disappears and the confirm button reads `Delete branch`

### Requirement: The remote checkbox is only offered for a real remote counterpart

The checkbox SHALL NOT appear in any of these cases:

- the branch has no upstream;
- its upstream remote is `.`;
- its upstream branch has a different name from the local branch;
- the upstream's remote-tracking ref does not exist.

The branch-and-worktree delete dialog is out of scope and stays unchanged.

#### Scenario: No upstream
- **WHEN** the user deletes a local branch with no upstream
- **THEN** the confirmation has no remote checkbox

#### Scenario: Upstream already gone
- **WHEN** the branch's upstream `origin/feature` was pruned after the forge deleted it
- **THEN** the confirmation has no remote checkbox and the local delete works as before

#### Scenario: Upstream is a differently-named shared branch
- **WHEN** local `feature` tracks `origin/main` (for example after `git checkout -b feature origin/main`)
- **THEN** the confirmation has no remote checkbox, so `main` can never be deleted on the remote from here

#### Scenario: Upstream is another local branch
- **WHEN** the branch tracks a local branch (upstream remote `.`)
- **THEN** the confirmation has no remote checkbox

### Requirement: The combined delete removes the remote branch before the local one

With the box ticked, the delete SHALL remove the remote branch first, then the local
branch:

- The remote delete SHALL be leased to the remote-tracking ref's tip as previewed, not
  to the local branch's tip.
- The local branch SHALL be deleted only after the remote delete succeeds, leased to the
  previewed local tip.
- A remote branch that is already gone SHALL count as success.

#### Scenario: Remote delete fails
- **WHEN** the remote delete fails (authentication, network, or a moved remote branch)
- **THEN** the local branch is not deleted
- **AND** the message says that nothing was deleted and gives the remote's reason

#### Scenario: Remote already gone at confirm time
- **WHEN** the server no longer has `feature` when the user confirms
- **THEN** `origin/feature` is removed, the local branch is still deleted, and the
  message reports both

#### Scenario: Local delete fails after the remote delete
- **WHEN** the remote delete succeeds but the local delete fails, for example because
  `feature` moved since the preview
- **THEN** `origin/feature` stays deleted and `feature` stays
- **AND** one message names what was deleted, what was kept, and why

#### Scenario: Local branch ahead of its upstream
- **WHEN** local `feature` has commits that `origin/feature` does not have
- **THEN** the remote delete is leased to `origin/feature`'s tip, not to `feature`'s

### Requirement: The combined delete acts on the repository it was confirmed in

Both deletes SHALL run against the repository the confirmation was opened on. Switching
tabs or repositories while they run SHALL NOT retarget either delete.

#### Scenario: Repository switched mid-run
- **WHEN** the user confirms the combined delete in repository A and switches to
  repository B before the local delete starts
- **THEN** the local delete still targets repository A, or is refused with a message to
  preview again
- **AND** no branch in repository B is deleted

### Requirement: The delete dialog shows each step until the delete finishes

After the user confirms a branch delete, ticked or not, the dialog SHALL stay open
and show one row per step (remote when ticked, local, refresh), each marked pending,
running, done, or failed. On success it SHALL close itself shortly after the last row;
on failure it SHALL stay open with the message under the failed row.

#### Scenario: Unticked delete
- **WHEN** the user confirms "Delete branch" without the remote
- **THEN** the dialog shows the local and refresh rows, ticks them off, and closes itself

#### Scenario: Slow remote
- **WHEN** the user confirms "Delete both" and the push to the remote takes several seconds
- **THEN** the dialog stays open with "Delete origin/feature" running and the local and refresh rows pending
- **AND** once the remote answers, the local row runs, then the refresh row

#### Scenario: Remote step fails
- **WHEN** the remote delete fails
- **THEN** the dialog title reads "Nothing was deleted", the remote row is marked failed, and the later rows stay pending

### Requirement: Closing the delete dialog does not stop the delete

Closing the delete dialog mid-run SHALL NOT stop the delete. A failure that lands after
the dialog was closed SHALL be shown as a notification.

#### Scenario: Closed mid-run
- **WHEN** the user closes the dialog while the delete runs and the delete then fails
- **THEN** the failure appears as a notification

### Requirement: A partial-failure message keeps the failure's own explanation

The message for a failed step SHALL put what was and was not deleted above git's
explanation of the failure. It SHALL keep that failure's tailored wording and actions,
such as the index-lock text, a hook's reasons, the Accounts link for an authentication
failure, or the server-side fix for a repository opened over SSH.

#### Scenario: Local delete hits a stale index lock
- **WHEN** the remote delete succeeds and the local delete fails on `.git/index.lock`
- **THEN** the message first says `origin/feature` was deleted and `feature` was kept, then gives the index-lock explanation

### Requirement: Pushing a branch that tracks a differently-named remote publishes its own name

When a local branch tracks a differently-named remote branch and has no explicit push remote overriding that upstream remote, GitLane SHALL route Push (toolbar, branch menu, and Commit & Push) to the Publish prompt pre-filled with `<target-remote>/<local-branch>` (derived from the backend-resolved upstream remote so a longer slashed remote name cannot hijack it) across `upToDate`, `ahead`, `behind`, and `diverged` — even when `<target-remote>/<local-branch>` already exists — and MUST hide leased force-push from both the toolbar and the branch menu.

#### Scenario: Local feature branch is ahead of a differently-named remote base

- **WHEN** `feat/mcp-apps-subscriptions` tracks `origin/develop` with no overriding push remote, is 1 commit ahead of `origin/develop`, and `origin/feat/mcp-apps-subscriptions` does not exist
- **THEN** toolbar Push and branch-menu Push are enabled and open the Publish prompt pre-filled with `origin/feat/mcp-apps-subscriptions`
- **AND** GitLane does not push `feat/mcp-apps-subscriptions` directly onto `origin/develop`

#### Scenario: Commit and Push on a branch tracking a differently-named remote base

- **WHEN** the user runs Commit & Push on `feat/mcp-apps-subscriptions` while it tracks `origin/develop` and `origin/feat/mcp-apps-subscriptions` does not exist
- **THEN** GitLane opens the Publish prompt pre-filled with `origin/feat/mcp-apps-subscriptions` instead of pushing directly to `origin/develop`

#### Scenario: Diverged branch tracking a differently-named remote hides force-push in toolbar and branch menu

- **WHEN** `feat/mcp-apps-subscriptions` is checked out, tracks `origin/develop` with no overriding push remote, is both ahead of and behind `origin/develop`, and `origin/feat/mcp-apps-subscriptions` does not exist
- **THEN** neither the toolbar nor the branch context menu offers Force push
- **AND** Push opens the Publish prompt pre-filled with `origin/feat/mcp-apps-subscriptions`

#### Scenario: Local feature branch is behind a differently-named remote base

- **WHEN** `feat/mcp-apps-subscriptions` tracks `origin/develop`, is behind `origin/develop`, and `origin/feat/mcp-apps-subscriptions` does not exist
- **THEN** Push is enabled and opens the Publish prompt pre-filled with `origin/feat/mcp-apps-subscriptions`

#### Scenario: Triangular fork workflow preserves explicit push remote

- **WHEN** `feat/mcp-apps-subscriptions` tracks `upstream/develop`, has `branch.feat/mcp-apps-subscriptions.pushRemote` (or `remote.pushDefault`) set to `origin`, and is ahead of `upstream/develop`
- **THEN** Push does not open a publish prompt targeting `upstream/feat/mcp-apps-subscriptions` and does not rewrite the branch's upstream tracking
- **AND** ordinary Push targets `origin/feat/mcp-apps-subscriptions`

#### Scenario: Namesake on an unrelated remote does not bypass the guard

- **WHEN** `feat/mcp-apps-subscriptions` tracks `origin/develop`, is ahead of `origin/develop`, `backup/feat/mcp-apps-subscriptions` exists on another remote, and `origin/feat/mcp-apps-subscriptions` does not exist
- **THEN** Push still opens the Publish prompt pre-filled with `origin/feat/mcp-apps-subscriptions` instead of pushing onto `origin/develop`

#### Scenario: Namesake already exists on the target remote

- **WHEN** `feat/mcp-apps-subscriptions` tracks `origin/develop` and `origin/feat/mcp-apps-subscriptions` already exists
- **THEN** GitLane still routes Push to the Publish prompt pre-filled with `origin/feat/mcp-apps-subscriptions` and hides Force push so neither action pushes onto `origin/develop`

#### Scenario: Slashed peer remote does not hijack default publish target

- **WHEN** `feat/topic` tracks `origin/feat/base` on remote `origin` and a second fetched remote named `origin/feat` exists
- **THEN** the Publish prompt pre-fills `origin/feat/topic` and submits explicit remote `origin` rather than `origin/feat/feat/topic` on `origin/feat`

### Requirement: Branch checked out in another worktree can be rebased in place

When the user drags a local branch that is checked out in another non-bare, non-prunable worktree (from its graph pill or navigator worktree row) onto a local branch, remote-tracking ref, or commit, GitLane SHALL offer Rebase in the drop action menu. Confirming SHALL replay that branch onto the target inside its owning worktree without switching or modifying the currently open tab's working tree.

#### Scenario: Rebase a branch held in a linked worktree onto a local branch
- **WHEN** the user opens the main worktree, drags a branch checked out in a linked worktree onto `latest`, and confirms Rebase
- **THEN** the linked worktree replays its branch onto `latest`, the graph updates to show the new tip, and the main worktree's `HEAD`, index, and working files remain unchanged

#### Scenario: Rebase confirmation names the owning worktree and skips checkout
- **WHEN** the user chooses Rebase for a branch checked out in another worktree
- **THEN** the confirmation dialog names that owning worktree and the target ref, and does not list a checkout step

#### Scenario: Rebase refuses when the owning worktree already has an active operation or dirty conflict
- **WHEN** the owning worktree already has a rebase or bisect in progress, or has conflicting uncommitted changes
- **THEN** GitLane refuses the rebase with an actionable error and leaves both worktrees unchanged

### Requirement: Detached worktrees can be dragged onto a target to rebase or fast-forward

GitLane SHALL allow dragging any non-bare, non-prunable detached worktree from its graph pill, its navigator worktree row, or the active detached `HEAD` pill onto a local branch, remote-tracking ref, or commit. The drop action menu SHALL offer **Rebase** onto the target, and SHALL also offer **Fast-forward** when the target commit is a descendant of the worktree's `HEAD`. Bare and prunable worktrees SHALL NOT be draggable.

#### Scenario: Drag a detached worktree onto a newer branch to rebase
- **WHEN** the user drags a detached worktree pill onto `latest` and confirms Rebase
- **THEN** GitLane replays that detached worktree's commits onto `latest` in place, leaving its `HEAD` detached at the new tip without modifying the currently open tab's working tree

#### Scenario: Drag a detached worktree onto a descendant commit to fast-forward
- **WHEN** the user drags a detached worktree onto a branch or commit that is a direct descendant of the worktree's `HEAD`
- **THEN** the drop action menu offers both Fast-forward and Rebase, and choosing Fast-forward advances that worktree's detached `HEAD` and working files to the target

#### Scenario: Detached worktree drop menu stays focused on moving the worktree
- **WHEN** the user drops a detached worktree onto a local branch
- **THEN** the drop action menu does not offer Merge or Reset

#### Scenario: Bare or prunable worktrees are not draggable
- **WHEN** a worktree entry in the navigator is bare or prunable
- **THEN** dragging it does not start a branch or worktree drag gesture

### Requirement: Worktree rebase and fast-forward validate live worktree identity and HEAD

Before mutating a worktree, GitLane MUST verify that the target path is a currently registered non-bare, non-prunable worktree of the repository and that its live `HEAD` matches the commit captured when the user initiated the action. If the worktree was removed, switched branches, or moved to another commit in the meantime, GitLane MUST refuse without mutating any worktree.

#### Scenario: Detached worktree HEAD moved before confirmation
- **WHEN** another process advances or detaches the worktree to a different commit after the drop menu opened and the user confirms Rebase
- **THEN** GitLane rejects the rebase as stale and asks the user to refresh and try again

#### Scenario: Unregistered path is rejected
- **WHEN** a worktree rebase or fast-forward request names a path that is not a registered worktree of the repository
- **THEN** GitLane rejects the request without running Git in that directory

### Requirement: Conflicts during a rebase in another worktree prompt to open that worktree

When a rebase executed in another (non-active) worktree pauses due to merge conflicts, GitLane SHALL keep the currently open tab in place, refresh the repository state, and display a dialog naming the conflicted worktree with options to **Open worktree**, **Open in new tab**, or **Stay here**. When a rebase executed in the *currently active* detached worktree pauses on conflicts, GitLane SHALL transition directly into the existing conflict resolution workspace.

#### Scenario: Rebase in another worktree hits a conflict
- **WHEN** the user drags another worktree onto `latest`, confirms Rebase, and Git stops on a conflict in that worktree
- **THEN** the current tab stays on its existing worktree, the graph refreshes, and a dialog offers to open the conflicted worktree in the current tab, open it in a new tab, or stay here

#### Scenario: Choosing Open in new tab jumps to the conflicted worktree
- **WHEN** the user clicks Open in new tab in the cross-worktree conflict dialog
- **THEN** GitLane opens that worktree in a new tab showing its active rebase conflict workspace

#### Scenario: Rebase of the active detached worktree hits a conflict
- **WHEN** the user drags the active detached `HEAD` pill onto `latest`, confirms Rebase, and Git stops on a conflict
- **THEN** GitLane opens the conflict resolution workspace in the current tab without showing the cross-worktree conflict dialog

### Requirement: Remote-branch checkout creates a local branch for configured and unconfigured remote-tracking refs

When the user checks out a remote-tracking ref whose local counterpart does not exist, GitLane SHALL create and switch to a local branch at that remote-tracking ref. When a configured Git remote's fetch refspecs map that ref, the new local branch SHALL track the remote-tracking ref; otherwise (such as `git-svn` refs with no `[remote "<name>"]` entry, single-segment remote refs, or narrow fetch refspecs), GitLane SHALL create the local branch without upstream tracking instead of failing.

#### Scenario: Standard configured remote branch creates a tracking local branch
- **GIVEN** a repository with `[remote "origin"]` configured to fetch `refs/remotes/origin/*`, `refs/remotes/origin/release` present, and no local branch named `release`
- **WHEN** the user checks out `origin/release` from the branch context menu or by double-clicking its ref pill
- **THEN** GitLane creates local branch `release` at `refs/remotes/origin/release`, checks it out, and sets its upstream to `origin/release`

#### Scenario: Unconfigured `git-svn`-style remote-tracking ref creates a non-tracking local branch
- **GIVEN** a repository with `refs/remotes/origin/release` present, no `[remote "origin"]` section in `.git/config`, and no local branch named `release`
- **WHEN** the user checks out `origin/release` from the branch context menu or by double-clicking its ref pill
- **THEN** GitLane creates local branch `release` at `refs/remotes/origin/release` without upstream tracking and checks it out
- **AND** GitLane does not fail with `fatal: a branch is expected, got remote branch 'origin/release'` or a tracking setup error

#### Scenario: Single-segment remote-tracking ref creates a non-tracking local branch
- **GIVEN** a repository with `refs/remotes/git-svn` present, no configured remote matching it, and no local branch named `git-svn`
- **WHEN** the user checks out `git-svn` as a remote-tracking ref
- **THEN** GitLane creates local branch `git-svn` at `refs/remotes/git-svn` without upstream tracking and checks it out

#### Scenario: Configured remote with a narrow fetch refspec falls back to non-tracking creation
- **GIVEN** a repository with `[remote "origin"]` whose fetch refspec only maps `refs/remotes/origin/main`, `refs/remotes/origin/release` present, and no local branch named `release`
- **WHEN** the user checks out `origin/release`
- **THEN** GitLane creates local branch `release` at `refs/remotes/origin/release` without upstream tracking and checks it out

### Requirement: Detached checkout of a remote-tracking ref detaches HEAD explicitly

GitLane SHALL offer detached checkout on remote-tracking refs in the branch context menu alongside local checkout, and SHALL execute detached remote checkouts in detached mode against the explicit `refs/remotes/<name>` reference. Detached remote checkout MUST NOT invoke local branch switching, MUST NOT modify any same-named local branch, and MUST show the full remote ref name as the pending and feedback label.

#### Scenario: Detached checkout from the branch context menu on a remote ref with an existing local branch
- **GIVEN** a repository with local branch `feature` and remote-tracking ref `origin/feature`
- **WHEN** the user chooses `Checkout origin/feature detached` from the context menu of `origin/feature`
- **THEN** `HEAD` becomes detached at the commit of `refs/remotes/origin/feature`
- **AND** local branch `feature` remains unchanged
- **AND** the checkout progress and feedback display `origin/feature` rather than a 7-character truncated prefix

#### Scenario: Detached checkout from the branch context menu on a remote-only ref
- **GIVEN** a repository with `refs/remotes/origin/release` (with or without `[remote "origin"]` configured) and no local branch named `release`
- **WHEN** the user chooses `Checkout origin/release detached` from the context menu of `origin/release`
- **THEN** `HEAD` becomes detached at the commit of `refs/remotes/origin/release`
- **AND** no local branch named `release` is created

### Requirement: Remote-branch checkout refuses unrelated-history divergence without mutating refs

When a local branch with the same short name already exists and shares no common ancestor with the target remote-tracking ref, GitLane SHALL classify the branches as diverged (unless they are equivalent root commits with the same tree) and refuse the checkout without moving `HEAD`, the working tree, or the local branch.

#### Scenario: Existing local branch has unrelated history from the remote-tracking ref
- **GIVEN** a repository where local branch `release` and `refs/remotes/origin/release` are unrelated histories with different trees
- **WHEN** the user checks out `origin/release`
- **THEN** GitLane refuses the checkout with a divergence error naming both refs rather than a raw `merge-base` failure
- **AND** `HEAD`, the working tree, and local branch `release` remain unchanged

#### Scenario: Existing local branch matches or is ahead of an unconfigured remote-tracking ref
- **GIVEN** a repository with no `[remote "origin"]` where local branch `release` already points at or ahead of `refs/remotes/origin/release`
- **WHEN** the user checks out `origin/release`
- **THEN** GitLane switches to local branch `release` at its existing tip without overwriting it

### Requirement: Remote-branch checkout succeeds on repositories with an unborn HEAD

When a repository has an unborn `HEAD` (no local commits yet) and one or more remote-tracking refs, GitLane SHALL allow checking out a remote-tracking ref as a local branch or as a detached `HEAD`, whether the target branch name differs from or matches the unborn `HEAD` branch name.

#### Scenario: Checking out a remote-tracking ref whose name differs from unborn HEAD
- **GIVEN** a repository with unborn `HEAD` pointing at `refs/heads/master` and `refs/remotes/origin/release` present (with or without `[remote "origin"]`)
- **WHEN** the user checks out `origin/release`
- **THEN** GitLane creates local branch `release` at `refs/remotes/origin/release` and switches `HEAD` to `release`

#### Scenario: Checking out a remote-tracking ref whose name matches unborn HEAD
- **GIVEN** a repository with unborn `HEAD` pointing at `refs/heads/master` and `refs/remotes/origin/master` present (with or without `[remote "origin"]`)
- **WHEN** the user checks out `origin/master`
- **THEN** GitLane creates local branch `master` at `refs/remotes/origin/master` and `HEAD` points at `master`

#### Scenario: Detached checkout of a remote-tracking ref from an unborn HEAD
- **GIVEN** a repository with unborn `HEAD` pointing at `refs/heads/master` and `refs/remotes/origin/release` present
- **WHEN** the user chooses detached checkout on `origin/release`
- **THEN** `HEAD` becomes detached at the commit of `refs/remotes/origin/release` and no local branch is created

### Requirement: An incomplete hand-off names every change left in a stash

When a hand-off moves the branch but cannot re-apply the source worktree's changes, and the destination's own uncommitted changes were set aside first, the result SHALL say that the destination's changes are also kept in a stash. Neither stash SHALL be dropped by the hand-off.

#### Scenario: Source changes cannot be re-applied

- **WHEN** the user hands off `feature` to a worktree with uncommitted changes, and re-applying the source's changes fails because an untracked file is already there
- **THEN** the result says that both the carried changes and the destination's own changes are kept in stashes
- **AND** both stashes are still in the stash list

#### Scenario: Source changes conflict

- **WHEN** re-applying the source's changes leaves conflicts and the destination's own changes were set aside
- **THEN** the result asks the user to resolve the carried changes and says that the destination's own changes are kept in a stash
- **AND** finishing the carry does not drop the destination's stash

#### Scenario: Destination was clean

- **WHEN** re-applying the source's changes fails and the destination had no uncommitted changes
- **THEN** the result mentions only the carried changes

### Requirement: Merge preview inspects conflicts without modifying repository state

When previewing a merge between two commit-ish refs, GitLane SHALL compute whether the merge is clean or conflicting without modifying the working tree, the index, or `HEAD`.

#### Scenario: Clean merge preview in drag-and-drop menu
- **GIVEN** two diverged branches with non-overlapping changes
- **WHEN** the user drops the source branch onto the target branch and opens the drag-and-drop action menu
- **THEN** the merge action displays a clean-merge indicator (`0 conflicts`)
- **AND** `git status` and `HEAD` remain unchanged

#### Scenario: Conflicting merge preview lists files and region counts
- **GIVEN** two branches that modify overlapping hunks in `src/a.ts` (two hunks) and `src/b.ts` (one hunk)
- **WHEN** the user opens the drag-and-drop merge menu for those branches
- **THEN** the merge action displays `2 files · 3 conflicts`
- **AND** expanding the preview lists `src/a.ts` (`2 regions`) and `src/b.ts` (`1 region`) without starting a merge

#### Scenario: Binary or modify-delete conflict reports zero text regions
- **GIVEN** a merge where a binary file or delete/modify path conflicts
- **WHEN** the merge preview runs
- **THEN** the conflicting path is listed with `0` text conflict regions and labeled as a non-text conflict

#### Scenario: Older Git version degrades gracefully
- **GIVEN** a host with Git older than 2.38 where `git merge-tree --write-tree` is unsupported
- **WHEN** the merge preview runs
- **THEN** GitLane returns an unavailable preview state and keeps the merge action usable without showing an error dialog

#### Scenario: Very large conflict lists are capped
- **GIVEN** a merge that would conflict in more than 200 files
- **WHEN** the merge preview runs
- **THEN** the first 200 paths are listed and the indicator shows the count as a floor (`200+ files`)

#### Scenario: Preview cannot match the real merge
- **GIVEN** a repository with a custom merge driver, a merge strategy configured for the target branch, or a partial clone missing the needed blobs
- **WHEN** the merge preview runs
- **THEN** GitLane returns an unavailable preview state without running the driver or contacting a remote
- **AND** the merge action stays usable
