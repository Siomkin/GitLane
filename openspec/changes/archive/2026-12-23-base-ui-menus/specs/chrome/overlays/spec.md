# Spec Delta

## ADDED Requirements

### Requirement: Menus are operable from the keyboard

Every menu SHALL let the user move between its items with Up and Down, jump to the ends with Home and End, move to an item by typing the start of its label, and run the current item with Enter or Space. Movement SHALL wrap at both ends.

#### Scenario: Moving through a context menu
- **WHEN** the user opens a commit context menu and presses Down twice
- **THEN** the second item is highlighted and focused

#### Scenario: Wrapping at the end
- **WHEN** the last item of a menu is highlighted and the user presses Down
- **THEN** the first item is highlighted

#### Scenario: Typing to find an item
- **WHEN** a menu is open and the user types the first letters of an item's label
- **THEN** that item is highlighted without being run

#### Scenario: Running an item
- **WHEN** an item is highlighted and the user presses Enter
- **THEN** the same action runs as when the item is clicked, exactly once

#### Scenario: Toggling options in a menu that stays open
- **WHEN** the user toggles a column in the graph columns menu with Space
- **THEN** the column changes, its checked state is announced, and the menu stays open on that item

### Requirement: Unavailable menu items explain themselves

A menu item that is currently unavailable SHALL be reachable with the arrow keys and announced as unavailable, together with its reason when one is given. It MUST NOT run by click or by key.

#### Scenario: Reaching an unavailable item
- **WHEN** the user moves to an unavailable item that shows a reason
- **THEN** the item is announced as unavailable with that reason

#### Scenario: Activating an unavailable item
- **WHEN** the user clicks an unavailable item or presses Enter on it
- **THEN** no action runs and the menu stays open

### Requirement: Inline submenus work from the keyboard

An inline submenu row SHALL expand and collapse with Enter or Space without closing the menu, and SHALL announce whether it is expanded. While expanded, its child items SHALL be part of the menu's arrow-key order directly after their parent row. At most one submenu SHALL be expanded at a time.

#### Scenario: Entering an expanded submenu
- **WHEN** the user highlights `Copy`, presses Enter, then presses Down
- **THEN** the submenu is expanded and its first child is highlighted

#### Scenario: Expanding a second submenu
- **WHEN** one submenu is expanded and the user expands another
- **THEN** the first one collapses and the menu stays open

### Requirement: Dismissing a menu or popover affects only that surface

Escape, a press outside, and the window losing focus SHALL each close an open menu or popover without running anything. Escape SHALL close only the topmost surface. The press that dismisses a menu MUST NOT also activate what is under the pointer.

#### Scenario: Escape in a menu inside a dialog
- **WHEN** a menu or popover is open inside a dialog and the user presses Escape
- **THEN** the menu or popover closes and the dialog stays open

#### Scenario: Escape in a menu over a review
- **WHEN** a menu is open over the diff review and the user presses Escape
- **THEN** the menu closes and the review stays open

#### Scenario: Clicking away from a context menu
- **WHEN** a context menu is open and the user clicks a different commit row
- **THEN** the menu closes and the selected commit does not change

#### Scenario: Escape during text composition
- **WHEN** a popover contains a text field and Escape cancels an input-method composition in it
- **THEN** the popover stays open

#### Scenario: Switching to another application
- **WHEN** a menu or popover is open and the GitLane window loses focus
- **THEN** it closes

### Requirement: Focus returns after a menu or popover closes

When a menu or popover closes from the keyboard, focus SHALL return to the control that opened it, or to the element focused before a context menu opened. When the chosen action opens another surface, that surface SHALL keep focus.

#### Scenario: Escape returns to the trigger
- **WHEN** the user opens the conflict view menu from its button and presses Escape
- **THEN** the button has focus

#### Scenario: An item opens a dialog
- **WHEN** the user picks an item that opens a prompt or confirmation
- **THEN** focus is in the new dialog, and the dialog is not closed by the menu closing

### Requirement: Menus and popovers stay inside the window

A menu or popover SHALL be placed fully inside the window, moving away from an edge it would cross, and SHALL scroll internally when it is taller than the window. It SHALL adjust when its content grows while open.

#### Scenario: Context menu opened near a corner
- **WHEN** the user right-clicks a commit near the bottom-right corner of the window
- **THEN** the whole menu is visible

#### Scenario: Submenu expanded near the bottom edge
- **WHEN** expanding an inline submenu would push the menu past the bottom of the window
- **THEN** the menu moves or scrolls so that every item can be reached

### Requirement: Panels with mixed controls are not announced as menus

A panel whose rows hold several controls, or that contains form fields or free text, SHALL be announced as a popover and not as a menu. Tab SHALL reach every control in it, including when it is opened from inside a dialog.

#### Scenario: Agent picker inside a dialog
- **WHEN** the user opens the agent picker in the AI actions dialog and presses Tab repeatedly
- **THEN** focus reaches each agent and its model control without jumping back to the dialog
