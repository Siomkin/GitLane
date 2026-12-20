# Spec Delta

## ADDED Requirements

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
