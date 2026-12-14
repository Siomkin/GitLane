# Spec Delta

## MODIFIED Requirements

### Requirement: Pinned sidebar stays interactive without blocking workspace shortcuts

While pinned on the commit history graph, selecting a ref, worktree, or stash SHALL keep the sidebar open, grouping and search SHALL work identically, and global workspace shortcuts SHALL stay active. The docked sidebar SHALL yield on all non-history views without clearing the pinned preference, restoring on return to history. The branch trigger and Open Navigator shortcut SHALL focus the sidebar search when docked, and open the floating overlay when yielded.

#### Scenario: Focusing the pinned sidebar via the trigger or keyboard shortcut
- **GIVEN** the branch navigator is pinned in the history workspace
- **WHEN** the user clicks the branch trigger or presses the Open Navigator keyboard shortcut
- **THEN** focus moves to the pinned sidebar's search input and no floating overlay opens

#### Scenario: Pinned sidebar yields cleanly to Pull Requests and Conflict layouts
- **GIVEN** the branch navigator is pinned
- **WHEN** the user switches to the Pull Requests view or enters a blocking merge/rebase conflict resolution view
- **THEN** the Pull Requests list or conflict workspace occupies the shell cleanly without duplicating left sidebars
- **AND** returning to the history workspace restores the docked branch sidebar

#### Scenario: Pinned sidebar yields cleanly on non-history workspaces and restores on return
- **GIVEN** the branch navigator is pinned
- **WHEN** the user enters a non-history workspace (Changes, single-file or stacked diff review, commit compare or file history, or repository file viewer)
- **THEN** the docked left sidebar yields so the active workspace reclaims the full left width
- **AND** the pinned preference remains enabled
- **WHEN** the user returns to the commit history graph
- **THEN** the docked branch sidebar restores automatically at its saved width

#### Scenario: Opening the navigator overlay on demand while the pinned sidebar is yielded
- **GIVEN** the branch navigator is pinned and the user is viewing a non-history workspace where the docked sidebar has yielded (such as Changes or single-file diff review)
- **WHEN** the user clicks the branch trigger or presses the Open Navigator keyboard shortcut
- **THEN** the branch navigator opens as a floating overlay without squeezing the underlying workspace
- **WHEN** the user returns to the commit history graph
- **THEN** any open floating overlay closes and the docked branch sidebar resumes without duplicating sidebars

## ADDED Requirements

### Requirement: Top-level navigator sections collapse and expand in the All view

In the navigator's `All` view, each non-empty top-level section header (`Branches`, `Remotes`, `Worktrees`, `Tags`, `Stashes`) SHALL toggle collapsing or expanding all rows in that section via click or keyboard (`Enter` or `Space`). All sections SHALL default to expanded. Collapsing a section SHALL hide its rows while keeping its header, item count, and any right-aligned header action independently interactive.

#### Scenario: Collapsing a long Tags section hides its rows while preserving the count
- **GIVEN** the branch navigator is open on the `All` view with 20 tags and 3 stashes
- **WHEN** the user clicks the `Tags` section header
- **THEN** all tag rows and tag prefix folders collapse out of the list
- **AND** the `Tags` header remains visible showing its count of `20` and collapsed chevron state
- **AND** the `Stashes` section below it moves up immediately without scrolling past tags

#### Scenario: Header actions stay interactive independently of section collapse
- **GIVEN** the `All` view displays the `Worktrees` section header with a bulk "Remove detached" action
- **WHEN** the user activates the "Remove detached" button
- **THEN** the bulk worktree removal confirmation triggers without toggling the `Worktrees` section's collapsed state

#### Scenario: Dedicated category tabs are unaffected by All-view section collapse
- **GIVEN** the user has collapsed the `Tags` section in the `All` view
- **WHEN** the user selects the dedicated `Tags` category tab in the category rail
- **THEN** the tag list renders normally

### Requirement: Collapsed top-level sections persist globally and auto-expand during search

Top-level section collapse state SHALL persist globally across repository switches, navigator close/reopen, overlay/docked mode toggles, and application restarts, with corrupt or unrecognized stored values degrading safely to all sections expanded. While a search query is active in the `All` view, sections containing matching items SHALL temporarily expand without mutating saved collapse state, and clearing the search query SHALL restore the persisted collapse state untouched.

#### Scenario: Section collapse state persists across repository switches and app restarts
- **GIVEN** the user collapses `Tags` and `Remotes` in repository A
- **WHEN** the user switches to repository B or restarts GitLane and opens the navigator on `All`
- **THEN** `Tags` and `Remotes` remain collapsed while `Branches`, `Worktrees`, and `Stashes` remain expanded

#### Scenario: Search temporarily expands matching collapsed sections and restores fold state on clear
- **GIVEN** the `Tags` section containing `v2.10.0` is collapsed by the user
- **WHEN** the user types `v2.10` into the navigator search input on the `All` view
- **THEN** the `Tags` section temporarily expands to display `v2.10.0`
- **WHEN** the user clears the search input
- **THEN** the `Tags` section returns to its collapsed state

#### Scenario: Corrupt persisted section collapse state degrades safely to all expanded
- **GIVEN** persisted UI preferences contain an invalid or unrecognized `collapsedNavSections` value
- **WHEN** GitLane starts
- **THEN** GitLane launches cleanly with all top-level navigator sections expanded
