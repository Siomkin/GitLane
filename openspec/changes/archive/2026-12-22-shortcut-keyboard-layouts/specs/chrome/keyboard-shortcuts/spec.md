# chrome/keyboard-shortcuts Delta

## RENAMED Requirements

- FROM: `### Requirement: Recording captures physical key chords, cancels on Escape, and resets on Delete or Backspace`
- TO: `### Requirement: Recording captures printed key chords, cancels on Escape, and resets on Delete or Backspace`

## MODIFIED Requirements

### Requirement: Recording captures printed key chords, cancels on Escape, and resets on Delete or Backspace

While recording, a non-modifier keypress (with optional platform modifier, Shift, or Alt, excluding reserved `Tab` and `Shift+Tab`) SHALL be captured as the shortcut chord by the character printed on the key. Modifier-only keys keep recording active, `Escape` cancels without closing Settings, and unmodified `Backspace` or `Delete` restores the default.

#### Scenario: Capturing a modified chord
- **GIVEN** the Push shortcut row is in recording mode on macOS
- **WHEN** the user presses ⌘⌥P
- **THEN** Push is bound to ⌘⌥P, recording ends, and the row displays ⌘⌥P

#### Scenario: Capturing a bare single-key shortcut
- **GIVEN** the Pull shortcut row is in recording mode
- **WHEN** the user presses the key labelled L without modifiers
- **THEN** Pull is bound to L and recording ends

#### Scenario: Pressing a modifier alone does not finish recording
- **GIVEN** a shortcut row is in recording mode
- **WHEN** the user presses only Shift or Control
- **THEN** the row remains in recording mode and the binding is unchanged

#### Scenario: Reserved Tab and Shift+Tab focus keys cannot be bound
- **GIVEN** a shortcut row is in recording mode
- **WHEN** the user presses Tab or Shift+Tab
- **THEN** the chord is not assigned to the shortcut and keyboard focus traversal remains intact

#### Scenario: Escape cancels recording without closing Settings
- **GIVEN** a shortcut row is in recording mode inside Settings
- **WHEN** the user presses Escape
- **THEN** recording is cancelled, the previous binding is preserved, and Settings remains open
- **AND** a subsequent Escape closes Settings

#### Scenario: Backspace or Delete restores the default binding
- **GIVEN** the Push shortcut has a custom binding and its row is in recording mode
- **WHEN** the user presses Backspace or Delete with no modifiers
- **THEN** Push reverts to its platform default binding and recording ends

#### Scenario: Recording the same chord as the default clears the override
- **GIVEN** the Push shortcut has a custom binding and its row is in recording mode
- **WHEN** the user presses Push's default chord
- **THEN** Push is restored to its default binding and is no longer marked as modified

#### Scenario: Recording on a French keyboard shows the pressed letter
- **GIVEN** the Push shortcut row is in recording mode and the active layout is French
- **WHEN** the user presses ⌘ with the key labelled A and Alt
- **THEN** Push is bound to ⌘⌥A and the row displays ⌘⌥A
