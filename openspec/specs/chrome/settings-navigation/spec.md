# settings-navigation Specification

## Purpose

Defines how the global App settings window and the repo-scoped Repository settings window link to each other. It covers connecting an account for a remote, returning to the repository afterwards, and dismissing the inline commit-identity picker without changing anything.

## Requirements

### Requirement: Remote offers a connect-account action
In Repository settings, each HTTPS remote whose provider GitLane can connect SHALL offer an action that opens App settings → Accounts on that provider's connect view. The action reads "Connect <Provider> account…" when no account matches the remote. When the remote shows an account dropdown, it reads "Connect another…".

#### Scenario: GitHub remote with no matching account
- **GIVEN** a repository whose `origin` is an HTTPS github.com remote and no connected GitHub account for that host
- **WHEN** the user clicks "Connect GitHub account…" on `origin`'s Account row
- **THEN** Repository settings closes and App settings opens on Accounts with the GitHub connect view showing

#### Scenario: Remote that already has accounts to choose from
- **GIVEN** an HTTPS github.com remote showing an account dropdown
- **WHEN** the user clicks "Connect another…"
- **THEN** App settings opens on Accounts with the GitHub connect view showing

#### Scenario: SSH or unsupported remote
- **WHEN** a remote uses an SSH URL, or its host belongs to a forge GitLane cannot connect
- **THEN** its Account row shows the existing explanatory note and no connect action

### Requirement: App settings returns to the repository it was opened from
When App settings was opened by a remote's connect action, it SHALL show a "← Back to <repo>" link. The link closes App settings and opens Repository settings on the remotes section. Closing App settings any other way SHALL drop the return target without reopening anything.

#### Scenario: Back after connecting
- **GIVEN** App settings opened from `origin`'s connect action in repository `Siomkin/Cadence`
- **WHEN** the user clicks "← Back to Siomkin/Cadence"
- **THEN** App settings closes and Repository settings opens scrolled to Remotes

#### Scenario: Plain close
- **GIVEN** App settings opened from a remote's connect action
- **WHEN** the user closes App settings with ✕ or Escape
- **THEN** no settings window remains open, and a later App settings open shows no Back link

#### Scenario: Opened normally
- **WHEN** App settings is opened from the toolbar or a menu
- **THEN** no Back link is shown

### Requirement: A newly connected account is bound on return
On returning through the Back link, if the originating remote had no bound account and exactly one account that matches the remote's host has appeared since the hand-off, that account SHALL be bound to the remote. Otherwise the remote's binding SHALL be left unchanged.

#### Scenario: One new matching account
- **GIVEN** an unbound github.com remote, and the user connects one new github.com account from its connect action
- **WHEN** the user returns through the Back link
- **THEN** the remote's Account shows the new account

#### Scenario: Remote already bound
- **GIVEN** a remote bound to `@alice`, and the user connects `@bob` through "Connect another…"
- **WHEN** the user returns through the Back link
- **THEN** the remote stays bound to `@alice` and `@bob` is offered in the dropdown

#### Scenario: Nothing connected
- **WHEN** the user returns without connecting an account
- **THEN** the remote's binding is unchanged

### Requirement: Each settings window links to the other
When a repository is open, the App settings sidebar SHALL show a "Repository settings" card at its top, under the window header, naming the repository; it closes App settings and opens Repository settings. With no repository open, the card SHALL be hidden. Repository settings SHALL show the matching "App settings" card in the same place.

#### Scenario: Repository open
- **GIVEN** repository `backend` is open
- **WHEN** the user clicks the "Repository settings · backend" card at the top of the App settings sidebar
- **THEN** App settings closes and Repository settings for `backend` opens

#### Scenario: No repository open
- **WHEN** App settings is open and no repository is open
- **THEN** the sidebar shows no Repository settings card

#### Scenario: Back to App settings
- **WHEN** the user clicks the "App settings" card at the top of the Repository settings sidebar
- **THEN** Repository settings closes and App settings opens

### Requirement: The identity picker can be cancelled
The expanded commit-identity list in Repository settings SHALL offer a Cancel control. Cancel and Escape SHALL collapse the list and leave the repository's identity unchanged. Escape SHALL NOT close Repository settings while the list is expanded.

#### Scenario: Cancel button
- **GIVEN** the user clicked "Change" and the identity list is expanded with `Work` selected
- **WHEN** the user clicks Cancel
- **THEN** the list collapses, `Work` remains the commit identity, and no git config is written

#### Scenario: Escape
- **GIVEN** the identity list is expanded
- **WHEN** the user presses Escape
- **THEN** the list collapses and Repository settings stays open
- **AND** a second Escape closes Repository settings

### Requirement: The identity picker links to creating a new identity
The expanded commit-identity list SHALL offer a "New identity…" action that opens App settings → Identities with a new-identity editor.

#### Scenario: New identity
- **WHEN** the user clicks "New identity…" in the expanded list
- **THEN** Repository settings closes and App settings opens on Identities with an empty new-identity editor

### Requirement: Repository settings deep-links to editing a specific remote

Opening Repository settings on the Remotes section with a target remote SHALL scroll that remote's card into view once the remote list finishes loading, enter its inline editor, and focus its URL input. If the targeted remote is not present after loading, Repository settings SHALL stay open on the Remotes section without entering edit mode or showing an error.

#### Scenario: Deep-linking to edit an existing remote
- **GIVEN** a repository with configured remotes `origin` and `upstream`
- **WHEN** the user triggers Edit remote URL… for `upstream`
- **THEN** Repository settings opens on Remotes, scrolls `upstream` into view, opens `upstream`'s inline editor, and focuses its URL field

#### Scenario: Deep-linking to a remote that disappeared before load finished
- **GIVEN** a deep-link targets remote `upstream` that was removed before the remote list loaded
- **WHEN** the Remotes panel finishes loading
- **THEN** Repository settings remains open on Remotes with no row in edit mode and clears the pending target

### Requirement: Repository settings deep-links to the expanded Add remote form

Opening Repository settings on the Remotes section with an add-remote target SHALL expand the Add remote form once the remote list finishes loading, scroll it into view, and focus its remote-name input.

#### Scenario: Deep-linking to add a new remote
- **WHEN** the user triggers Add remote… from the branch navigator or a remote context menu
- **THEN** Repository settings opens on Remotes with the Add remote form expanded, scrolled into view, and its name input focused

### Requirement: Pending Remotes deep-link targets are one-shot and repo-scoped

A pending Remotes deep-link target SHALL be consumed at most once and SHALL be cleared when Repository settings closes or when the active repository switches. Opening Repository settings SHALL also dismiss any open context menu and the floating (unpinned) branch navigator overlay so Escape and clicks belong solely to Repository settings.

#### Scenario: Reopening Repository settings does not replay a consumed target
- **GIVEN** the user previously opened Repository settings via Add remote… and then closed Repository settings
- **WHEN** the user opens Repository settings normally from the toolbar
- **THEN** the Add remote form starts collapsed and no row automatically enters edit mode

#### Scenario: Switching repositories discards an unconsumed target
- **GIVEN** Repository settings is opened with an edit target for `origin` in repository A
- **WHEN** the user switches to repository B before the target is consumed
- **THEN** Repository settings closes and the pending target is discarded

#### Scenario: Deep-linking from the floating branch navigator dismisses the overlay
- **GIVEN** the branch navigator is open as a floating unpinned overlay
- **WHEN** the user triggers Add remote… or Edit remote URL… from the navigator or its context menu
- **THEN** the floating navigator overlay closes and Repository settings opens on Remotes
- **AND** pressing Escape closes Repository settings immediately
