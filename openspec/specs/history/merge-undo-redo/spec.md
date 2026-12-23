# history/merge-undo-redo Specification

## Purpose

Provides reflog-backed local merge history for the current branch so users can step Back (undo) and Forward (redo) through local merges or jump to a step from a history dropdown, with automatic confirmation whenever working tree changes or newer commits would be affected.

## Requirements

### Requirement: Local merge history is derived from the current branch reflog

GitLane SHALL derive local merge history exclusively from the current branch's reflog without persisting separate undo state. Each step SHALL record its pre-merge commit, post-merge commit, source label, merge kind (merge commit or fast-forward), timestamp, and whether each commit object still exists locally. Fast-forward pulls, fast-forwards made by checking out a remote branch, and in-progress conflicted merges MUST NOT appear as merge steps.

#### Scenario: Merge commit and fast-forward appear in history
- **WHEN** the user merges a branch with a merge commit and then fast-forwards the same branch locally
- **THEN** both operations appear in the current branch's local merge history in newest-first order with their pre-merge and post-merge commits

#### Scenario: Terminal git merge is recognized
- **WHEN** the user runs `git merge feature` in a terminal outside GitLane and the repository refreshes
- **THEN** that merge appears in the current branch's local merge history and can be stepped Back and Forward

#### Scenario: Resolved conflicted merge enters history only after completion
- **GIVEN** a local merge stops on conflicts
- **WHEN** the conflict is still in progress
- **THEN** the incomplete merge does not appear in local merge history and Back and Forward are disabled
- **AND** once the user resolves the conflicts and commits the merge, it appears in local merge history

#### Scenario: Pull fast-forward is excluded from merge history
- **WHEN** the user pulls upstream commits with a fast-forward pull
- **THEN** the pull entry does not appear in local merge history and does not enable Back

#### Scenario: Remote branch checkout fast-forward is excluded from merge history
- **GIVEN** `main` is checked out and behind `origin/main`
- **WHEN** the user checks out `origin/main`, which fast-forwards `main`
- **THEN** that fast-forward does not appear in local merge history and does not enable Back

#### Scenario: History persists across application restarts
- **GIVEN** a local merge was performed on the current branch
- **WHEN** the user restarts GitLane and reopens the repository
- **THEN** the merge history and its Back and Forward availability are preserved from the branch reflog

#### Scenario: Non-checked-out fast-forward records a merge reflog entry
- **WHEN** the user fast-forwards a local branch that is not currently checked out and later checks out that branch
- **THEN** the fast-forward appears in that branch's local merge history and can be stepped Back

### Requirement: Merge history cursor is derived from HEAD and object availability

GitLane SHALL derive the Back target from merge steps whose pre-merge commit still exists locally: the newest one whose post-merge commit equals `HEAD`, or, when there is none, the newest one whose post-merge commit is an ancestor of `HEAD`. GitLane SHALL derive the Forward target as the newest merge step whose pre-merge commit equals `HEAD` and whose post-merge commit still exists locally. Detached `HEAD`, unborn branches, and active conflict operations SHALL yield no Back or Forward target.

#### Scenario: Consecutive merges step Back and Forward in order
- **GIVEN** two consecutive local merges `M1` (from `C0`) and `M2` (from `M1`) on `main`
- **WHEN** the user steps Back twice and then steps Forward twice
- **THEN** `HEAD` moves `M2` → `M1` → `C0` → `M1` → `M2`, landing on the exact original merge commit OIDs with identical commit graph structure

#### Scenario: Back targets the merge HEAD sits on after an earlier merge was repeated
- **GIVEN** fast-forward merges `A` → `B` and `B` → `C` were both stepped Back, and `A` → `B` was then merged again by hand
- **WHEN** the user steps Forward to `C` and then steps Back
- **THEN** the Back target is `B`, not `A`

#### Scenario: Stepping Back then merging a different branch updates the Forward target
- **GIVEN** merge `M1` (`C0` → `M1`) was stepped Back to `C0` and a new merge `M2` (`C0` → `M2`) was performed
- **WHEN** the user steps Back from `M2` to `C0`
- **THEN** the Forward target is the newer merge `M2`, not `M1`

#### Scenario: Garbage-collected merge commit disables Forward without re-merging
- **GIVEN** `HEAD` is at a step's pre-merge commit whose post-merge commit object no longer exists locally
- **WHEN** GitLane evaluates Forward availability
- **THEN** that step is unavailable for Forward and GitLane does not silently re-run a merge against the branch name

#### Scenario: Switching branches updates the cursor to the new branch
- **GIVEN** branch `main` has a recent local merge and branch `feature` has no local merges
- **WHEN** the user checks out `feature`
- **THEN** Back and Forward become disabled for `feature` and reflect `feature`'s own reflog

#### Scenario: Detached HEAD or unborn branch disables merge stepping
- **WHEN** the repository is on a detached `HEAD` or an unborn branch with no commits
- **THEN** Back and Forward are disabled with an explanatory tooltip

### Requirement: Clean adjacent Back and Forward steps execute in one click

When the working tree has no uncommitted tracked changes and no untracked files obstructing the target commit, and `HEAD` is directly at the Back step's post-merge commit or the Forward step's pre-merge commit, stepping Back or Forward SHALL reset the current branch to the target commit directly without a confirmation dialog, leaving `git status` clean and remaining on the current branch.

#### Scenario: Stepping Back immediately after a local merge
- **GIVEN** a clean working tree on `main` right after merging `feature` (`C0` → `M1`)
- **WHEN** the user clicks Back or presses the Undo merge shortcut
- **THEN** `main` resets to `C0` without a confirmation dialog, `git status` is clean, working tree files match `C0`, and `HEAD` remains on `main`

#### Scenario: Stepping Forward immediately after stepping Back
- **GIVEN** `main` was just stepped Back from `M1` to `C0` with a clean working tree
- **WHEN** the user clicks Forward or presses the Redo merge shortcut
- **THEN** `main` returns to the exact commit `M1` without a confirmation dialog and the commit graph matches the pre-undo state

#### Scenario: Cross-branch merge stays on the merged destination branch after Back
- **GIVEN** the user started on `feature` and merged `feature` into `main`, which checked out `main` and created `M1`
- **WHEN** the user clicks Back
- **THEN** `main` resets to its pre-merge commit and `HEAD` stays on `main`

### Requirement: Dirty worktrees, newer commits, and stale state fail closed to confirmation or refusal

GitLane MUST NOT silently discard uncommitted tracked changes, delete obstructing untracked files, or drop commits created after a merge. Whenever uncommitted tracked changes, untracked obstructions, or commits ahead of the merge step exist, Back or Forward SHALL open the reset confirmation preview listing affected commits and files. If the branch moved before execution, the backend MUST refuse with a stale-lease error.

#### Scenario: Uncommitted changes trigger the reset confirmation preview
- **GIVEN** a local merge completed on `main` and the user then modified a tracked file without committing
- **WHEN** the user triggers Back
- **THEN** the reset confirmation preview opens listing the uncommitted changes, and cancelling leaves `main` and the working tree untouched

#### Scenario: Commits created after a merge trigger the reset confirmation preview
- **GIVEN** a local merge `M1` completed on `main` and the user created a new commit `C2` on top of `M1`
- **WHEN** the user triggers Back
- **THEN** the reset confirmation preview opens listing `C2` and `M1` as commits leaving the branch tip before any reset occurs

#### Scenario: Worktree dirtied between click and backend execution falls back safely
- **GIVEN** the UI believed the working tree was clean when the user triggered Back
- **WHEN** a tracked edit or obstructing untracked file appears on disk before the backend executes the reset
- **THEN** the backend does not mutate the repository and GitLane routes the user to the reset confirmation preview

#### Scenario: Branch moved externally before execution is refused
- **GIVEN** the user triggered Back while `HEAD` was observed at `M1`
- **WHEN** another process moves `main` to a different commit before the backend executes
- **THEN** the backend refuses with a stale-lease error and instructs the user to refresh

### Requirement: Recover toolbar control opens Back, Forward, local merge history, and full reflog recovery

The existing Recover toolbar button SHALL remain the single recovery entry point (adding no extra toolbar button) and SHALL show a subtle indicator when a local merge Back or Forward step is available. Clicking Recover SHALL open a popover containing Back and Forward buttons at the top (each with enabled/disabled tooltips), the current branch's local merge step list below, and a footer action to open the full Reflog recovery dialog.

#### Scenario: Recover button signals available merge undo without adding toolbar chrome
- **WHEN** `main` has an undoable merge from `feature` (pre-merge `a1b2c3d`)
- **THEN** the existing Recover toolbar button shows an availability indicator with a tooltip summarizing the undoable merge, and no additional toolbar button is added

#### Scenario: Popover top bar shows Back and Forward with enabled and disabled tooltips
- **GIVEN** `main` has an undoable merge from `feature` (pre-merge `a1b2c3d`) and no redoable merge
- **WHEN** the user opens the Recover popover
- **THEN** the popover header shows an enabled Back button with a tooltip naming `feature`, `main`, and `a1b2c3d` and a disabled Forward button with a tooltip stating there is no merge to redo on the current branch

#### Scenario: Popover lists merge steps, jumps on click, and links to full Reflog recovery
- **GIVEN** the current branch has local merge steps in its reflog
- **WHEN** the user opens the Recover popover
- **THEN** each row displays the step's timestamp, source and target branch, merge kind and short OID, and status (active, undone, or unavailable)
- **AND** clicking an active step targets its pre-merge commit while clicking an undone step targets its post-merge commit, routing through direct clean execution when adjacent and clean or through the reset confirmation preview otherwise
- **AND** clicking the "Open full Reflog recovery…" footer action closes the popover and opens the Reflog recovery dialog

#### Scenario: Unavailable popover row cannot be activated and empty states explain why
- **WHEN** a merge step in the popover has a missing target commit object, or the branch has no local merges, is detached, unborn, or in conflict resolution
- **THEN** an unavailable row cannot trigger a reset, Back and Forward are disabled with explanatory tooltips, and "Open full Reflog recovery…" remains accessible

#### Scenario: Long merge history keeps header actions and full Reflog recovery visible
- **WHEN** the current branch has more local merge steps than fit within the available window height
- **THEN** the popover stays bounded within the viewport, only the merge step list scrolls, and both the top Back and Forward buttons and the bottom "Open full Reflog recovery…" action remain visible without scrolling

### Requirement: Completed merge steps show a toast with the inverse action

After a Back step succeeds, GitLane SHALL show a toast reporting the undo with an action button to step Forward. After a Forward step succeeds, GitLane SHALL show a toast reporting the redo with an action button to step Back. Clicking the toast action SHALL only act if the same repository is still open.

#### Scenario: Stepping Back shows a toast with a Forward action
- **WHEN** the user steps Back from merging `feature` into `main`
- **THEN** a notification appears describing the undone merge with a Forward action button
- **AND** clicking Forward immediately steps back to the merge commit

#### Scenario: Stepping Forward shows a toast with a Back action
- **WHEN** the user steps Forward to restore the merge of `feature` into `main`
- **THEN** a notification appears describing the restored merge with a Back action button
- **AND** clicking Back immediately undoes the merge again

### Requirement: Merge history read is bounded and works on remote repositories

Reading local merge history SHALL enforce a documented entry bound and reflog scan cap and report truncation when capped. Both reading and stepping local merge history SHALL work on local and remote SSH repositories, and a background read failure SHALL preserve prior state or report unavailability rather than silently hiding errors.

#### Scenario: Large branch reflog is bounded and reports truncation
- **WHEN** a branch reflog contains more merge steps than the configured entry limit
- **THEN** GitLane returns at most the capped number of steps and marks the list as truncated

#### Scenario: Merge Back and Forward work on a remote SSH repository
- **GIVEN** a remote `ssh://` repository is open with a recent local merge on its current branch
- **WHEN** the user steps Back and then Forward
- **THEN** both operations execute on the remote host with the same cursor, safety checks, and confirmation behavior as a local repository
