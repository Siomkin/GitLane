# graph/ref-pills Specification

## Purpose

Defines the visual distinction between local and remote-tracking refs across commit-graph pills, collapsed local+remote pills, dialog ref chips, and branch navigator rows so users can distinguish local refs from remote refs at a glance in both light and dark themes.

## ADDED Requirements

### Requirement: Remote branch pills are visually distinct from local branch pills in both themes

Remote-tracking branch pills in the commit graph SHALL use dedicated themed surface and border tokens distinct from local branch pills in both light and dark themes, without colliding with the active HEAD accent color, the conflict color, or tag amber.

#### Scenario: Local and remote branch pills on the same commit are distinguishable at a glance
- **GIVEN** a commit has an expanded or separate local branch pill `main` (not checked out) and a remote-tracking branch pill `origin/main`
- **WHEN** the commit graph renders in either light theme or dark theme
- **THEN** the remote branch pill renders with a distinct remote surface tint and border treatment compared to the local branch pill
- **AND** neither pill uses the checked-out HEAD accent color or tag amber

### Requirement: Remote branch pills dim the remote prefix while emphasizing the branch name

Remote-tracking branch pills in the commit graph SHALL render the `<remote>/` prefix in a visually dimmed style and the branch name segment in the primary remote pill foreground color. The prefix boundary SHALL match the longest configured remote name so remote names containing `/` split accurately, falling back to the first `/` when no configured remote matches.

#### Scenario: Standard remote branch pill dims the remote prefix
- **GIVEN** a repository with configured remote `origin` and a remote-tracking ref `origin/feature/login`
- **WHEN** the commit graph renders the pill for `origin/feature/login`
- **THEN** `origin/` renders visually dimmed and `feature/login` renders emphasized
- **AND** the pill's accessible tooltip still displays the full ref name `origin/feature/login`

#### Scenario: Slashed remote name splits at the full remote boundary
- **GIVEN** a repository with configured remote `team/upstream` and a remote-tracking ref `team/upstream/main`
- **WHEN** the commit graph renders the pill for `team/upstream/main`
- **THEN** `team/upstream/` renders visually dimmed and `main` renders emphasized

### Requirement: Combined local-and-remote pills clearly indicate remote presence

When a local branch and its in-sync remote-tracking ref(s) collapse into a single combined pill, the trailing remote chip SHALL render with a clear cloud glyph and high-enough surface and icon contrast against both checked-out and non-current pill backgrounds in light and dark themes, appending the numeric count when more than one remote ref is collapsed.

#### Scenario: Non-current combined pill clearly shows its trailing remote cloud chip
- **GIVEN** a non-checked-out local branch `main` is in sync with `origin/main` on the same commit
- **WHEN** the commit graph renders the collapsed combined pill in light or dark theme
- **THEN** the trailing remote chip displays the cloud glyph in a clearly contrasted remote-tinted badge
- **AND** when two in-sync remotes are collapsed, the chip displays both the cloud glyph and `2`

### Requirement: Local, remote, and tag iconography and chip tones stay consistent across surfaces

Commit-graph pills, collapsed remote chips, branch navigator rows, and dialog ref chips SHALL share one consistent icon set for local branches, remote-tracking refs, and tags. Dialog ref chips for remote-tracking refs SHALL use the remote-tinted visual treatment rather than sharing the neutral commit/worktree chip style.

#### Scenario: Remote ref chip in a dialog matches the remote visual language
- **GIVEN** a confirmation dialog or drop menu displays a local branch chip, a remote-tracking ref chip, and a commit chip
- **WHEN** the dialog renders in light or dark theme
- **THEN** the remote ref chip shows the shared cloud icon with the remote-tinted surface and border treatment
- **AND** it is visually distinct from both the local branch chip and the neutral commit chip
