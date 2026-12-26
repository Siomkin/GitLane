# changes/stage-controls Delta

## REMOVED Requirements

### Requirement: Unchecked boxes appear only on hover or focus

**Reason**: Hidden boxes made staging hard to find (#875).
**Migration**: Replaced by "Unchecked boxes are always visible".

## ADDED Requirements

### Requirement: Unchecked boxes are always visible

An unchecked stage or include checkbox SHALL always show an outline, whether or not its row is
hovered or focused. Hovering the box SHALL tint it with the app accent, and keyboard focus SHALL
show a focus ring.

#### Scenario: Idle list shows every box

- **GIVEN** the Include view lists files that are not staged
- **WHEN** the pointer is elsewhere and no box has focus
- **THEN** each of those rows shows an empty outlined checkbox

#### Scenario: Unstaged difference shows its box

- **WHEN** the Include diff shows a difference that is not staged
- **THEN** an empty outlined checkbox is visible beside it without hovering

#### Scenario: Keyboard focus

- **WHEN** the user tabs onto an unchecked checkbox
- **THEN** the box shows a focus ring

## RENAMED Requirements

- FROM: `### Requirement: Checked and mixed boxes are always visible in a soft accent tint`
- TO: `### Requirement: Checked and mixed boxes look different`
- FROM: `### Requirement: A disabled box explains itself when revealed`
- TO: `### Requirement: A disabled box explains itself`

## MODIFIED Requirements

### Requirement: Checked and mixed boxes look different

A checked box SHALL be a square filled with the app accent and a white check mark. A partly checked
box SHALL be a square with a translucent accent tint, a light accent outline and an accent dash. The
same look SHALL be used in the multi-file review, the Include view, and the Staging area grouped by
tracked and untracked files.

#### Scenario: Staged file in review-all

- **WHEN** a file in the multi-file review is staged
- **THEN** its checkbox is filled with the accent and shows a white check, the same as a staged file in the Include view

#### Scenario: Partly staged file in review-all

- **WHEN** a file in the multi-file review has both staged and unstaged changes
- **THEN** its checkbox shows the tinted square with a dash, and ticking it stages the rest of the file

#### Scenario: Partly included folder

- **WHEN** some but not all files under a folder in the Include view are staged
- **THEN** the folder's checkbox shows the tinted square with a dash, not the filled square

#### Scenario: Accent colour follows settings

- **WHEN** the user changes the app accent colour
- **THEN** checked and mixed boxes use the new accent colour

### Requirement: A disabled box explains itself

When a checkbox cannot be toggled, it SHALL be shown dimmed and its tooltip SHALL give the reason.
Clicking it SHALL do nothing.

#### Scenario: Guarded file

- **GIVEN** a file whose staging is blocked during an in-progress operation
- **WHEN** the user hovers its checkbox
- **THEN** the dimmed box gives the blocking reason as its tooltip, and clicking it does not stage the file
