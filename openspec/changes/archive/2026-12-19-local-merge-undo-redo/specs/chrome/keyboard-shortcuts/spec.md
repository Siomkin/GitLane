## MODIFIED Requirements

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

## ADDED Requirements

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
