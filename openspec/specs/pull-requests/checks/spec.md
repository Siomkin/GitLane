# pull-requests/checks Specification

## Purpose

Summarise a pull request's CI checks as one status, and show it in the toolbar for the current branch as well as on the pull request page.

## Requirements

### Requirement: Checks are summarised as one status

GitLane SHALL summarise a pull request's checks as failed when any check failed, otherwise running when any is pending, otherwise passed when any passed, otherwise skipped when all were skipped. The toolbar and the pull request page SHALL use the same summary.

#### Scenario: Some checks were skipped
- **WHEN** nine checks passed and seven were skipped
- **THEN** the status is passed

#### Scenario: Every check was skipped
- **WHEN** a pull request has only skipped checks
- **THEN** the status is skipped, not passed

#### Scenario: A failure while others are running
- **WHEN** one check failed and another is pending
- **THEN** the status is failed

### Requirement: The toolbar shows check status for the current branch's pull request

When the checked-out branch has an open pull request, the toolbar SHALL show a status dot beside the pull request number, in colour and with an accessible name. Activating it SHALL show the count of each state that applies. Activating the counts SHALL open the pull request's Checks tab, and a separate action SHALL open the pull request on its provider.

#### Scenario: Checks have passed
- **GIVEN** the current branch's open pull request has nine passed and seven skipped checks
- **WHEN** the user activates the green status
- **THEN** GitLane shows nine passed and seven skipped, without rows for failed or pending

#### Scenario: Opening the checks
- **WHEN** the user activates the counts
- **THEN** the PRs view opens on that pull request's Checks tab

#### Scenario: The list is filtered to closed pull requests
- **GIVEN** the pull request list shows only closed pull requests
- **WHEN** the user opens the current branch's pull request or its checks from the toolbar
- **THEN** the list switches to open pull requests and shows that pull request

#### Scenario: Opening the pull request on its provider
- **WHEN** the user chooses the action to open the pull request on its provider
- **THEN** the pull request opens in the default browser

### Requirement: Running checks look active

While checks are running, the toolbar and the pull request page SHALL show an animated indicator for them. The indicator SHALL be still, and remain distinct from the other states, when the system asks for reduced motion.

#### Scenario: Checks are running
- **WHEN** the current branch's open pull request has a pending check
- **THEN** the toolbar dot and that check's icon on the pull request page fade in and out

#### Scenario: Reduced motion
- **GIVEN** the system asks for reduced motion
- **WHEN** a check is pending
- **THEN** its indicator does not move

### Requirement: The toolbar explains a missing check result

When there is no result for the current branch's open pull request, the dot SHALL be grey and activating it SHALL state why: the checks are loading, there are none to show, or they could not be read, with the provider's error. Activating the reason SHALL open the pull request's Checks tab.

#### Scenario: No checks
- **GIVEN** the current branch's open pull request has no checks
- **WHEN** the user activates the grey dot
- **THEN** GitLane says there are no checks to show

#### Scenario: The token cannot read checks
- **GIVEN** the provider refuses to return the checks
- **WHEN** the user activates the grey dot
- **THEN** GitLane says the checks could not be loaded and shows the provider's error

### Requirement: The toolbar check status stays current

While the dot is shown, GitLane SHALL read the checks again every minute while the window is visible, and whenever a refresh finds that the pull request changed. It SHALL NOT read them on a timer while the window is hidden. When a later read fails, the dot SHALL turn grey until a read succeeds, and GitLane SHALL keep the last counts and state that the checks could not be loaded, with the provider's error.

#### Scenario: Checks finish
- **GIVEN** the toolbar shows running checks
- **WHEN** they pass on the provider
- **THEN** the status turns to passed within about a minute, without a manual refresh

#### Scenario: The window is hidden
- **WHEN** the window stays hidden for several minutes
- **THEN** GitLane does not read the checks on a timer

#### Scenario: A later read fails
- **GIVEN** the toolbar shows passed checks
- **WHEN** the next read fails
- **THEN** the dot turns grey and stays grey during retries, the counts stay, and the dot's name and its popover say the checks could not be loaded
