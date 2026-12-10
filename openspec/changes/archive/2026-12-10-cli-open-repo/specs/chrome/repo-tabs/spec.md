# Spec Delta

## ADDED Requirements

### Requirement: Launch-supplied paths take focus over the persisted session while keeping open tabs

When GitLane launches with one or more CLI or OS-opened paths, startup restoration SHALL still reconcile persisted tabs (pruning removed worktrees and refreshing surviving tab metadata) without opening the previously active repository, and SHALL open and focus the launch-supplied path instead. This SHALL work on a fresh profile with no previously stored session, without flashing onboarding first.

#### Scenario: CLI path wins focus while keeping previous tabs

- **GIVEN** the previous session had open tabs `/home/user/alpha` and `/home/user/beta` with `/home/user/alpha` active
- **WHEN** GitLane launches with `/tmp/qa-repo`
- **THEN** `/home/user/alpha` and `/home/user/beta` remain in the tab strip as background tabs
- **AND** `/tmp/qa-repo` is opened as a tab and becomes the active repository without first loading `/home/user/alpha`

#### Scenario: Launch on a fresh profile with empty storage

- **GIVEN** no previously open tabs or last-active repository are stored
- **WHEN** GitLane launches with `/tmp/qa-repo`
- **THEN** `/tmp/qa-repo` opens directly as the active repository without requiring the folder picker

#### Scenario: Subdirectory or linked worktree resolves to its canonical tab

- **GIVEN** `/home/user/alpha` is already in the persisted tab strip
- **WHEN** GitLane launches with `/home/user/alpha/src/components`
- **THEN** `/home/user/alpha` becomes the active tab without creating a duplicate tab entry

#### Scenario: Linked worktree groups beside its main repository

- **GIVEN** `/home/user/alpha` is open in the tab strip
- **WHEN** GitLane launches with `/home/user/alpha-wt`, a linked worktree of `/home/user/alpha`
- **THEN** `/home/user/alpha-wt` opens as the active tab and is placed beside `/home/user/alpha` with its worktree metadata populated

#### Scenario: Launch with no paths preserves existing session restore

- **GIVEN** `/home/user/alpha` was the last active repository
- **WHEN** GitLane launches with no CLI or OS-opened paths
- **THEN** startup restoration reopens `/home/user/alpha` exactly as before

### Requirement: Multiple launch paths open in order with a deterministic active tab

When multiple repository paths are supplied in a single launch or OS open request, every valid repository SHALL be added to the tab strip (deduplicating canonical paths already open) in argument order, and the first valid repository SHALL become the active tab. Invalid sibling paths alongside at least one valid repository SHALL report a non-blocking error without adding broken tabs or overriding the active repository.

#### Scenario: Opening two valid repositories at once

- **WHEN** GitLane launches with `/tmp/repo-one` and `/tmp/repo-two`
- **THEN** both `/tmp/repo-one` and `/tmp/repo-two` appear in the tab strip in that order
- **AND** `/tmp/repo-one` is the active repository and `/tmp/repo-two` is watched as a background tab

#### Scenario: One invalid path alongside a valid repository

- **WHEN** GitLane launches with `/tmp/not-a-repo` and `/tmp/repo-two`
- **THEN** `/tmp/repo-two` opens as the active repository
- **AND** a non-blocking notification reports that `/tmp/not-a-repo` could not be opened, without adding a broken tab for it

### Requirement: Invalid or non-repository launch target uses missing-repository recovery

When a single launch or OS-opened path is an existing directory with no git repository or a nonexistent path, GitLane SHALL route it through the existing missing-repository recovery screen — offering Initialize as git repo for a non-repository directory, and Remove, Retry, or Locate for missing paths — matching the native folder picker.

#### Scenario: Launching on an existing folder with no git repository

- **GIVEN** `/tmp/plain-folder` exists on disk and is not inside a git repository
- **WHEN** GitLane launches with `/tmp/plain-folder`
- **THEN** the missing-repository recovery screen opens for `/tmp/plain-folder` with the Initialize as git repo action available

#### Scenario: Launching on a nonexistent path

- **WHEN** GitLane launches with `/tmp/does-not-exist`
- **THEN** the missing-repository recovery screen opens showing `/tmp/does-not-exist` with Remove, Retry, and Locate actions

### Requirement: Warm-instance open requests protect unsaved editor drafts

When an already-running GitLane instance receives an external open-path request while an in-app file editor has unsaved changes, switching the active repository SHALL ask the user before discarding the draft. Declining SHALL keep the draft and active repository intact.

#### Scenario: Warm open while an editor draft is dirty

- **GIVEN** GitLane is running with an unsaved edit in `/home/user/alpha`
- **WHEN** macOS delivers an open request for `/home/user/beta`
- **THEN** GitLane asks the user to confirm discarding unsaved changes before switching to `/home/user/beta`
- **AND** declining keeps `/home/user/alpha` and its unsaved draft untouched

#### Scenario: Warm open when no editor draft is dirty

- **GIVEN** GitLane is running with `/home/user/alpha` open and no unsaved editor changes
- **WHEN** macOS delivers an open request for `/home/user/beta`
- **THEN** `/home/user/beta` opens immediately and becomes the active tab while `/home/user/alpha` remains open
