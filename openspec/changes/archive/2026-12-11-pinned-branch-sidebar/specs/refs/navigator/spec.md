# Spec Delta

## MODIFIED Requirements

### Requirement: Nested leaf rows preserve full ref identity and actions

In Tree mode, a nested leaf row SHALL display its relative leaf segment while preserving the full ref name for reveal navigation, tooltips, accessibility labels, drag-and-drop branch operations, pinning, and right-click context menus. Section header counts SHALL continue to count actual refs and SHALL NOT count folder rows.

#### Scenario: Clicking or right-clicking a nested branch leaf operates on the full ref name
- **GIVEN** `feature/payment` is displayed as leaf `payment` inside the `feature` folder
- **WHEN** the user clicks `payment` while the navigator is unpinned
- **THEN** the commit graph jumps to the tip of `feature/payment` and the navigator overlay closes
- **WHEN** the user clicks `payment` while the navigator is pinned as a sidebar
- **THEN** the commit graph jumps to the tip of `feature/payment` and the pinned sidebar stays open
- **WHEN** the user right-clicks `payment`
- **THEN** the branch context menu opens targeting `feature/payment`

#### Scenario: Section header count excludes folder rows
- **GIVEN** `Branches` contains 5 local branches grouped under 2 folders in the `All` view
- **WHEN** the navigator renders the `Branches` section header
- **THEN** the section header count displays `5`

## ADDED Requirements

### Requirement: Unpinned branch navigator opens as a full-height left overlay

When the branch navigator is unpinned (the default state), opening it SHALL display a full-height floating overlay aligned to the left edge of the workspace over the commit graph without resizing or squeezing the underlying commit graph. Pressing Escape, clicking outside the overlay, or selecting a ref SHALL dismiss the overlay.

#### Scenario: Opening the unpinned navigator floats at full workspace height over the graph
- **GIVEN** the branch navigator is unpinned and the commit graph is visible
- **WHEN** the user clicks the branch trigger button in the action bar
- **THEN** the branch navigator opens along the left edge spanning the full height of the workspace area
- **AND** the commit graph behind it retains its full width without reflowing

#### Scenario: Dismissing the unpinned overlay restores the unobstructed graph
- **GIVEN** the unpinned branch navigator overlay is open
- **WHEN** the user presses Escape or clicks outside the overlay
- **THEN** the overlay closes immediately

### Requirement: Pin button to the left of search toggles between overlay and docked sidebar

The branch navigator header SHALL provide a pin toggle button immediately to the left of the search input. Activating it while unpinned SHALL immediately dock the navigator as a persistent left sidebar and dismiss the floating overlay; activating it while pinned SHALL immediately undock the sidebar and restore unpinned overlay behavior.

#### Scenario: Pinning from the overlay docks the sidebar immediately
- **GIVEN** the branch navigator is unpinned and open as a floating overlay
- **WHEN** the user clicks the pin button to the left of the search input
- **THEN** the floating overlay disappears and the branch navigator docks as a persistent left sidebar beside the commit graph
- **AND** the pin button reflects the active pinned state

#### Scenario: Unpinning from the docked sidebar reverts to overlay mode immediately
- **GIVEN** the branch navigator is pinned as a persistent left sidebar
- **WHEN** the user clicks the pin button to the left of the search input
- **THEN** the docked left sidebar closes immediately and the commit graph reclaims the freed horizontal width
- **AND** subsequently clicking the branch trigger opens the full-height floating overlay again

### Requirement: Pinned state and sidebar width default safely and persist across restarts

The branch navigator SHALL default to unpinned for users without a saved preference. Once pinned, both the pinned state and the user-dragged sidebar width SHALL persist across repository switches and application restarts. Corrupt or out-of-range persisted values SHALL degrade safely to defaults.

#### Scenario: Pinned state and resized width survive restart and repository switch
- **GIVEN** the user pins the branch navigator and drags its right border handle to resize the sidebar
- **WHEN** the user switches repositories or restarts GitLane
- **THEN** the branch navigator remains docked on the left at the saved clamped width

#### Scenario: Default state remains unpinned on fresh install or corrupt preference
- **GIVEN** no saved pin preference exists or the stored value is invalid
- **WHEN** GitLane launches and opens a repository
- **THEN** the branch navigator starts unpinned and only appears when opened as an overlay

### Requirement: Pinned sidebar stays interactive without blocking workspace shortcuts

While the branch navigator is pinned, selecting a ref, worktree, or stash SHALL keep the sidebar open, tree/flat grouping and search filtering SHALL continue to work identically, and global workspace keyboard shortcuts SHALL remain active. Clicking the branch trigger or invoking the Open Navigator shortcut while pinned SHALL focus the sidebar search input instead of opening a duplicate overlay.

#### Scenario: Focusing the pinned sidebar via the trigger or keyboard shortcut
- **GIVEN** the branch navigator is pinned in the history workspace
- **WHEN** the user clicks the branch trigger or presses the Open Navigator keyboard shortcut
- **THEN** focus moves to the pinned sidebar's search input and no floating overlay opens

#### Scenario: Pinned sidebar yields cleanly to Pull Requests and Conflict layouts
- **GIVEN** the branch navigator is pinned
- **WHEN** the user switches to the Pull Requests view or enters a blocking merge/rebase conflict resolution view
- **THEN** the Pull Requests list or conflict workspace occupies the shell cleanly without duplicating left sidebars
- **AND** returning to the history workspace restores the docked branch sidebar
