# chrome/overlays Delta

## RENAMED Requirements

- FROM: `### Requirement: Keyboard shortcuts match the physical key`
- TO: `### Requirement: Keyboard shortcuts match the printed key`

## MODIFIED Requirements

### Requirement: Keyboard shortcuts match the printed key

Every registry shortcut, including the file editor's save shortcut, SHALL match the character printed on the key together with its modifiers. When the active layout types no Latin character on that key, the key's US position SHALL decide. The digit row SHALL always match by position.

#### Scenario: Russian keyboard layout
- **WHEN** the active layout is Russian and the user presses ⌘S in the file editor with unsaved changes
- **THEN** the file is saved

#### Scenario: German or French keyboard layout
- **GIVEN** the current branch has an undoable local merge and focus is on the commit graph
- **WHEN** the active layout is German or French and the user presses the key labelled Z with ⌘
- **THEN** GitLane triggers merge Back
- **AND** the key at the US Z position (labelled Y or W) does not

#### Scenario: French digit row
- **GIVEN** at least two repository tabs are open and the first is active
- **WHEN** the active layout is French and the user presses ⌘ with the second key of the digit row, which types é
- **THEN** the second tab becomes active
