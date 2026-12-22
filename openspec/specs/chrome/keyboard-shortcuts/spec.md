# chrome/keyboard-shortcuts Specification

## Purpose

Defines user customization of GitLane's global command keyboard shortcuts in Settings, including interactive key recording, conflict handling, per-item and global reset, persistent storage with safe fallback, and consistent dispatch and UI hint rendering.

## Requirements

### Requirement: Single-chord global shortcuts are customizable while fixed shortcuts stay read-only

Settings → Keyboard Shortcuts SHALL allow rebinding every single-chord global command shortcut (tab previous/next, Commits/PRs view, branch navigator, Settings, terminal toggle, review, AI actions, push, pull, new branch, stash, back to graph, undo merge, and redo merge). Multi-key range shortcuts (tab 1–9) and contextual editor, dialog, search, and list-navigation shortcuts SHALL remain read-only.

#### Scenario: Customizable row enters recording mode
- **GIVEN** Settings → Keyboard Shortcuts is open
- **WHEN** the user activates the binding control on a customizable global command row (such as Push, Undo merge, or Redo merge)
- **THEN** that row enters recording mode and waits for a keypress

#### Scenario: Fixed shortcut row cannot be edited
- **GIVEN** Settings → Keyboard Shortcuts is open
- **WHEN** the user inspects a contextual shortcut (such as Save the open file or Submit the focused form) or the tab 1–9 range shortcut
- **THEN** the row is shown as read-only and offers no recording or reset control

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

### Requirement: Conflicting bindings prompt for replacement or re-entry

When a recorded chord matches the effective binding of another shortcut, GitLane MUST NOT silently assign duplicate chords. If the conflicting shortcut is customizable, the UI SHALL name the conflicting command and offer to replace it (unbinding the conflicting shortcut) or pick another key. If the conflicting shortcut is fixed, the UI SHALL explain the conflict and require picking another key without offering replacement.

#### Scenario: Replacing a conflicting customizable shortcut
- **GIVEN** Pull is bound to its default chord and Push is in recording mode
- **WHEN** the user presses Pull's current chord and confirms Replace
- **THEN** Push takes that chord and Pull becomes unassigned (shown as not set)

#### Scenario: Cancelling a conflict keeps both bindings intact
- **GIVEN** Pull is bound to its default chord and Push is in recording mode
- **WHEN** the user presses Pull's current chord and chooses to pick another key or presses Escape
- **THEN** neither Push nor Pull changes

#### Scenario: Colliding with a fixed shortcut cannot replace it
- **GIVEN** Push is in recording mode
- **WHEN** the user presses a chord owned by a fixed shortcut (such as ⌘S for Save, ⌘1 for tab 1–9, bare or Shift-modified Enter/Space for graph selection, or ⌘/Ctrl+Space / ⌘/Ctrl+Shift+Space for graph additive selection)
- **THEN** the UI warns that the chord conflicts with that fixed shortcut, offers no Replace action, and leaves both bindings unchanged

### Requirement: Modified shortcuts are clearly marked and can be reset individually or all at once

Any shortcut whose effective binding differs from its platform default (including an unassigned shortcut) SHALL display a visible Modified indicator and a per-row reset control that restores its default binding. Whenever at least one shortcut is modified, Settings → Keyboard Shortcuts SHALL offer a Reset all control that restores every shortcut to its default.

#### Scenario: Resetting a single modified shortcut
- **GIVEN** Push is rebound to a custom chord and Pull is unassigned
- **WHEN** the user clicks the reset control on the Push row
- **THEN** Push returns to its default binding, its Modified indicator disappears, and Pull remains unassigned

#### Scenario: Resetting all shortcuts
- **GIVEN** Push is rebound and Pull is unassigned
- **WHEN** the user activates Reset all
- **THEN** both Push and Pull return to their default bindings, no Modified indicators remain, and Reset all is hidden or disabled

#### Scenario: Resetting a shortcut whose default is currently taken by another custom binding
- **GIVEN** Pull was rebound to Push's default chord (leaving Push unassigned)
- **WHEN** the user clicks reset on Push
- **THEN** Push is restored to its default chord and Pull is unbound so no duplicate effective chord exists

### Requirement: Custom bindings and unassigned shortcuts take effect across dispatch and UI hints

The global shortcut dispatcher SHALL match keystrokes against the merged registry-plus-overrides bindings and SHALL NOT trigger any shortcut whose effective binding is unassigned. All UI hints that display a customizable shortcut (Settings panel, context menus, and inline settings hints) SHALL reflect the effective binding immediately, omitting the hint badge when unassigned.

#### Scenario: Triggering a rebound global shortcut
- **GIVEN** Push is rebound from its default chord to ⌘⌥P
- **WHEN** the user presses ⌘⌥P outside text inputs and overlays
- **THEN** the Push command runs
- **AND** pressing the old default chord no longer triggers Push

#### Scenario: Bare-key and shell-control bindings stand down in text inputs and terminal
- **GIVEN** a global shortcut (including a terminal-safe shortcut such as Toggle Terminal) is rebound to a bare letter key, or on Windows/Linux to a shell control chord such as Ctrl+C or Ctrl+T or a non-US Ctrl+Shift chord producing `_` or `@`
- **WHEN** the user types that letter in a text input or presses that chord inside the focused integrated terminal
- **THEN** the input reaches the text field or terminal PTY normally and the global shortcut does not fire
- **AND** xterm yields a terminal-safe chord to GitLane only when the chord does not conflict with shell input (such as ⌘ chords on macOS, Ctrl+Shift+T / C0-free Ctrl+Shift chords on Windows/Linux, or built-in tab-switch defaults) and GitLane can execute the matched command (for example, a target tab exists for Ctrl+3)

#### Scenario: Unassigned shortcut does not fire and hides menu hint
- **GIVEN** AI Actions has been left unassigned by a conflict replacement
- **WHEN** the user opens a commit context menu or presses its former default chord
- **THEN** no shortcut badge is shown on the AI Actions menu item and pressing the former chord does not open AI Actions

#### Scenario: Rebound shortcut updates hints live
- **GIVEN** AI Actions is rebound to a custom chord
- **WHEN** the user views the commit context menu or the Prompts settings hint
- **THEN** both display the new custom chord without reloading the app

### Requirement: Shortcut overrides persist safely across restarts

Shortcut overrides SHALL persist across app restarts and survive repository switches. On startup, unknown shortcut IDs, overrides targeting non-customizable shortcuts, reserved focus-navigation chords (`Tab` / `Shift+Tab`), malformed chord objects, and duplicate effective chords MUST be safely discarded so affected shortcuts fall back to their platform defaults without failing launch.

#### Scenario: Persisting custom and unbound overrides across restart
- **GIVEN** the user rebinds Push to a custom chord and leaves Pull unassigned
- **WHEN** GitLane is restarted
- **THEN** Push keeps its custom chord and Pull remains unassigned

#### Scenario: Corrupted or unknown persisted overrides degrade to defaults
- **GIVEN** persisted UI state contains an unknown shortcut ID, an override for a contextual shortcut, or a chord missing a valid key code
- **WHEN** GitLane hydrates UI state on launch
- **THEN** invalid entries are ignored and all valid overrides and defaults load without error

### Requirement: Undo merge and Redo merge default to mod+Z and mod+shift+Z and yield to text inputs

GitLane SHALL bind Undo merge (merge Back) to `mod+Z` and Redo merge (merge Forward) to `mod+shift+Z` by default as global history shortcuts. When focus is inside a text input, textarea, select, contenteditable editor, open overlay, or integrated terminal, those shortcuts MUST NOT intercept the keystroke so native text undo/redo and terminal input continue to work.

#### Scenario: Pressing mod+Z outside text inputs triggers merge Back
- **GIVEN** the current branch has an undoable local merge and focus is on the commit graph
- **WHEN** the user presses `⌘Z` on macOS (or `Ctrl+Z` on Windows/Linux)
- **THEN** GitLane triggers merge Back

#### Scenario: Pressing mod+shift+Z outside text inputs triggers merge Forward
- **GIVEN** the current branch has a redoable local merge and focus is on the commit graph
- **WHEN** the user presses `⌘⇧Z` on macOS (or `Ctrl+Shift+Z` on Windows/Linux)
- **THEN** GitLane triggers merge Forward

#### Scenario: Pressing mod+Z inside a text input performs normal text undo
- **GIVEN** the current branch has an undoable local merge and focus is inside the commit message input or a search field
- **WHEN** the user presses `⌘Z` on macOS (or `Ctrl+Z` on Windows/Linux)
- **THEN** the keystroke is not intercepted by GitLane's global shortcut dispatcher and the text field performs standard text undo

#### Scenario: Disabled merge Back or Forward leaves the keystroke unhandled
- **GIVEN** the current branch has no undoable local merge
- **WHEN** the user presses `⌘Z` (or `Ctrl+Z`)
- **THEN** no merge reset runs and the keystroke is not swallowed
