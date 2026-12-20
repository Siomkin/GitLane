# Spec Delta

## REMOVED Requirements

### Requirement: Users can switch between Tree and Flat modes in both the navigator and Settings

**Reason**: Display-mode controls stay inline in their respective surfaces rather than duplicated in `Settings → General`.
**Migration**: Switch between Tree and Flat modes using the compact segmented toggle beside the branch navigator search input.

## ADDED Requirements

### Requirement: Users can switch between Tree and Flat modes in the navigator

GitLane SHALL provide a persisted global view-mode preference supporting **Tree** (default) and **Flat** modes. Users SHALL be able to switch modes immediately via a compact icon-only segmented toggle next to the navigator search input, without duplicating this toggle in `Settings → General`. Mode changes SHALL persist across restarts and repository switches, and corrupt or unrecognized persisted values SHALL degrade safely to Tree mode.

#### Scenario: Toggling between Tree and Flat in the navigator updates the list immediately and persists

- **GIVEN** the branch navigator is open in Tree mode showing folder rows
- **WHEN** the user clicks the Flat mode button beside the search input and restarts GitLane
- **THEN** folder rows disappear immediately, all refs render as a flat list with their full names, and Flat mode persists across the restart

#### Scenario: Settings General does not duplicate the navigator view-mode toggle

- **GIVEN** `Settings → General` is open
- **WHEN** the user inspects the General settings controls
- **THEN** no branch navigator Tree/Flat view-mode control is displayed

#### Scenario: Corrupt stored view mode degrades safely to Tree

- **GIVEN** persisted UI preferences contain an unrecognized navigator view mode such as `"grid"` or a non-string
- **WHEN** GitLane starts
- **THEN** GitLane launches cleanly and uses Tree mode
