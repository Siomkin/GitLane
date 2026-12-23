## ADDED Requirements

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
