# Spec Delta

## ADDED Requirements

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
