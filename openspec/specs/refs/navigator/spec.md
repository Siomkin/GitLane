# refs/navigator Specification

## Purpose

Defines hierarchical `/` tree grouping for local branches, remote branches, and tags in GitLane's ref navigator, including collapsible prefix groups, per-repository persisted collapse state, search auto-expansion, hoisted current and pinned refs, and synchronized Tree/Flat view switching in the navigator and Settings.

## Requirements

### Requirement: Branch, remote, and tag lists group hierarchically by `/` in Tree mode

When the navigator view mode is set to Tree, GitLane SHALL group local branches, remote branches, and tags whose names contain `/` into collapsible prefix folders in both the `All` view and the dedicated `Branches`, `Remotes`, and `Tags` category tabs. Refs without a `/` segment SHALL render at the root level below prefix groups in their section. Worktrees and Stashes SHALL remain flat in both modes.

#### Scenario: Local branches with `/` prefixes group into folders
- **GIVEN** a repository with local branches `main`, `develop`, `feature/login`, `feature/payment`, and `hotfix/urgent-fix` and navigator view mode set to Tree
- **WHEN** the user opens the branch navigator on `Branches` or `All`
- **THEN** `feature` renders as a collapsible folder row showing a count of `2` with nested leaf rows `login` and `payment`
- **AND** `hotfix` renders as a collapsible folder row showing a count of `1` with nested leaf row `urgent-fix`
- **AND** `main` and `develop` render at root depth without a parent folder

#### Scenario: Single-child intermediate prefix chains collapse into one folder row
- **GIVEN** local branches `release/v1.2/rc1` and `release/v1.2/hotfix-i18n` with no other refs directly under `release/`
- **WHEN** the user views `Branches` in Tree mode
- **THEN** `release/v1.2` renders as a single collapsible folder row showing a count of `2` with leaf rows `rc1` and `hotfix-i18n` directly beneath it

#### Scenario: Tags with `/` prefixes group alongside top-level tags
- **GIVEN** a repository with tags `v2.0.0`, `v1.9.0`, `prod/2026-04`, `prod/2026-03`, and `test/2026-02`
- **WHEN** the user opens the `Tags` category in Tree mode
- **THEN** `prod` (count `2`) and `test` (count `1`) render as collapsible folder rows containing their relative tag leaves (`2026-04`, `2026-03`, `2026-02`)
- **AND** `v2.0.0` and `v1.9.0` render at root depth ordered newest-first (`v2.0.0` above `v1.9.0`)

#### Scenario: Remote branches nest by remote and prefix segments
- **GIVEN** remote branches `origin/main`, `origin/feature/login`, and `origin/feature/payment`
- **WHEN** the user opens the `Remotes` category in Tree mode
- **THEN** `origin` renders as a collapsible folder row containing nested folder `feature` (with leaves `login` and `payment`) and leaf `main`

#### Scenario: Worktrees and Stashes remain ungrouped
- **GIVEN** navigator view mode is set to Tree
- **WHEN** the user views `Worktrees` or `Stashes` (or their sections under `All`)
- **THEN** worktree and stash rows render as flat lists without folder rows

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

### Requirement: Checked-out and pinned refs stay hoisted above the tree

In Tree mode, the checked-out (`HEAD`) branch and any pinned local branch, remote branch, or tag SHALL remain hoisted above the section's pin hairline separator and SHALL NOT be duplicated inside the collapsible tree below. Hoisted refs with a `/` prefix SHALL display their full name with a visually dimmed prefix before the leaf segment so path context remains visible.

#### Scenario: Checked-out slashed branch stays visible when its folder is collapsed
- **GIVEN** `feature/login` is the checked-out branch and `feature/payment` is an unpinned sibling
- **WHEN** the user collapses the `feature` folder in Tree mode
- **THEN** `feature/login` remains visible above the tree with its full name (`feature/` dimmed, `login` emphasized) and current-branch indicator
- **AND** `feature/payment` is hidden inside the collapsed `feature` folder (count `1`)

#### Scenario: Pinning a nested ref moves it above the separator
- **GIVEN** `release/v1.2/rc1` is rendered inside the `release/v1.2` folder
- **WHEN** the user pins `release/v1.2/rc1`
- **THEN** `release/v1.2/rc1` appears above the hairline separator with its full name (`release/v1.2/` dimmed, `rc1` emphasized) and is removed from the unpinned tree below

### Requirement: Group collapse state toggles interactively and persists per repository

Users SHALL be able to expand and collapse any prefix folder row by clicking it or activating it via keyboard (`Enter` or `Space`). Collapse state SHALL be scoped to both the repository and the ref section (so collapsing `feature` in local branches does not collapse a `feature` folder in tags or in another repository), and SHALL persist across closing the navigator, switching categories, and restarting GitLane. Unseen groups SHALL default to expanded.

#### Scenario: Collapsing a folder persists across navigator reopen and app restart
- **GIVEN** the user collapses the `hotfix` folder under `Branches` in repository A
- **WHEN** the user closes the navigator, restarts GitLane, and reopens the navigator in repository A
- **THEN** `hotfix` remains collapsed while previously expanded folders remain expanded

#### Scenario: Collapse state is isolated per repository and per ref section
- **GIVEN** repository A and repository B both contain a `feature/` branch prefix and repository A also contains a `feature/` tag prefix
- **WHEN** the user collapses `feature` under `Branches` in repository A
- **THEN** `feature` under `Tags` in repository A and `feature` under `Branches` in repository B remain expanded

### Requirement: Search filtering auto-expands matching groups without altering saved fold state

When a search query is active in Tree mode, GitLane SHALL match against each ref's full name (including `/` prefixes), render only groups that contain at least one matching ref, temporarily expand every ancestor group of a matching ref even if that group was collapsed by the user, and highlight matched substrings (3+ characters) in both group labels and leaf labels. Clearing the search query SHALL restore the user's persisted collapse state untouched.

#### Scenario: Search reveals a match inside a collapsed group and restores fold state on clear
- **GIVEN** the `hotfix` folder containing `hotfix/urgent-fix` is collapsed by the user
- **WHEN** the user types `urgent` into the navigator search input
- **THEN** the `hotfix` folder temporarily expands showing `urgent-fix` with `urgent` highlighted
- **WHEN** the user clears the search input
- **THEN** the `hotfix` folder returns to its collapsed state

#### Scenario: Query matching a folder prefix shows all refs beneath that prefix
- **GIVEN** local branches `feature/login`, `feature/payment`, and `main`
- **WHEN** the user types `feature` into the search input
- **THEN** the `feature` folder renders expanded with `feature` highlighted and shows `login` and `payment`, while `main` is filtered out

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

### Requirement: Remote root folders in Tree mode open a remote context menu

When the navigator is in Tree mode, right-clicking a folder row that owns a single configured remote SHALL open a remote context menu for that remote. Ownership SHALL derive from the configured remote recorded on descendant remote-tracking branches rather than splitting the folder path on `/`, supporting slashed remote names and single-child collapsed chains. Folders nested inside a remote's own root, multi-remote folders, and unconfigured remote folders SHALL NOT open the menu.

#### Scenario: Right-clicking a remote root folder opens remote actions
- **GIVEN** a repository with a configured remote `origin` and remote branches `origin/main` and `origin/feature/login` in Tree mode
- **WHEN** the user right-clicks the `origin` folder row
- **THEN** a remote context menu opens for `origin` offering Edit remote URL…, Add remote…, Copy remote URL, Manage remotes in settings…, and Remove remote…

#### Scenario: Remote name containing a slash resolves from branch ownership
- **GIVEN** a repository with a configured remote named `team/upstream` and remote branches `team/upstream/main` and `team/upstream/dev` in Tree mode
- **WHEN** the user right-clicks the `team/upstream` folder row
- **THEN** the remote context menu opens targeting `team/upstream`

#### Scenario: Single-child collapsed remote folder still resolves to its remote
- **GIVEN** a repository whose configured remote `origin` has only `origin/feature/a` and `origin/feature/b`, causing the top-level folder to render collapsed as `origin/feature`
- **WHEN** the user right-clicks the `origin/feature` top-level folder row
- **THEN** the remote context menu opens targeting `origin`

#### Scenario: Nested branch-prefix subfolder inside a remote does not open the remote menu
- **GIVEN** a repository with remote branches `origin/main`, `origin/feature/a`, and `origin/feature/b` in Tree mode
- **WHEN** the user right-clicks the nested `feature` folder row under `origin`
- **THEN** no remote context menu opens

#### Scenario: Folder spanning multiple remotes or an unconfigured remote fails closed
- **GIVEN** a repository with configured remotes `team/a` and `team/b` producing a shared `team` parent folder, or a remote-tracking ref whose remote is not configured
- **WHEN** the user right-clicks the shared `team` folder or the unconfigured remote's folder
- **THEN** no remote context menu opens

#### Scenario: Remote names that are prefixes of each other stay unambiguous
- **GIVEN** configured remotes `origin` and `origin/mirror` with remote branches `origin/main`, `origin/feature/a`, `origin/feature/b`, `origin/mirror/main`, and `origin/mirror/dev` in Tree mode
- **WHEN** the user right-clicks the shared `origin` folder or the nested `origin/feature` folder
- **THEN** no remote context menu opens
- **WHEN** the user right-clicks the `origin/mirror` folder
- **THEN** the remote context menu opens targeting `origin/mirror`

### Requirement: The remote context menu identifies its remote

The remote context menu SHALL be headed by the remote's name and host, with a Default badge when it is the repository's default remote.

#### Scenario: Header names the default remote
- **GIVEN** `origin` is the default remote on `github.com`
- **WHEN** the user opens its remote context menu
- **THEN** the header shows `origin`, a Default badge, and `github.com`

### Requirement: Remote context menu actions manage or inspect the configured remote

The remote context menu SHALL offer Edit remote URL…, Add remote…, Copy remote URL (or separate Copy remote fetch URL and Copy remote push URL when distinct and unredacted), Manage remotes in settings…, and Remove remote… in a danger group. Settings actions SHALL close the menu and open Repository settings on Remotes with the matching target; Remove remote… SHALL confirm before removing the remote and refreshing.

#### Scenario: Copy remote URL distinguishes identical and distinct fetch/push URLs
- **GIVEN** configured remote `origin` has identical fetch and push URLs
- **WHEN** the user opens the remote context menu for `origin`
- **THEN** a single Copy remote URL item is shown and copies the URL to the clipboard
- **WHEN** `origin` has distinct non-redacted fetch and push URLs
- **THEN** separate Copy remote fetch URL and Copy remote push URL items are shown

#### Scenario: Empty or redacted remote URLs are not offered for copying
- **GIVEN** configured remote `origin` has an empty URL or a fetch URL containing redacted credential markers (`***`)
- **WHEN** the user opens the remote context menu for `origin`
- **THEN** no Copy remote URL item is shown for the empty or redacted URL

#### Scenario: Removing a remote from the context menu requires confirmation
- **GIVEN** configured remote `upstream` is listed in the repository
- **WHEN** the user chooses Remove remote… from `upstream`'s context menu
- **THEN** a destructive confirmation dialog opens naming `upstream`
- **AND** confirming removes `upstream` and refreshes the repository

### Requirement: Remote branch context menus include remote-level actions for configured remotes

Right-clicking a remote-tracking branch — whether on a navigator row or a commit-graph ref pill — SHALL include a remote action group (Edit remote URL…, Add remote…, Copy remote URL, Manage remotes in settings…) when that branch belongs to a configured remote. Local branches and remote-tracking refs with no configured remote SHALL NOT display the remote action group.

#### Scenario: Remote branch row and graph pill expose remote actions
- **GIVEN** a repository with configured remote `origin` and remote branch `origin/main`
- **WHEN** the user right-clicks `origin/main` in the navigator or on its commit-graph pill
- **THEN** the branch context menu includes remote actions targeting `origin`

#### Scenario: Local branch and unconfigured remote ref omit remote actions
- **GIVEN** a repository with local branch `main` and an unconfigured remote-tracking ref `git-svn`
- **WHEN** the user right-clicks `main` or `git-svn`
- **THEN** no remote action group appears in the context menu

### Requirement: The navigator offers direct entry points to add a remote

The branch navigator SHALL expose "Add remote…" on the `Remotes` section header in `All` view whenever that section is shown (independent of section collapse), at the top of the non-empty `Remotes` tab, and in the `Remotes` tab empty state when no search query is active (including empty/unborn repos). Activating any entry point SHALL dismiss the floating navigator overlay and open Repository settings on Remotes with the Add remote form expanded.

#### Scenario: Adding a remote from the All-view Remotes header does not toggle collapse
- **GIVEN** the navigator is open on the `All` view with the `Remotes` section expanded
- **WHEN** the user clicks the `+` add-remote button on the `Remotes` section header
- **THEN** Repository settings opens on Remotes with the Add remote form expanded
- **AND** the `Remotes` section remains expanded

#### Scenario: Adding a remote from an empty Remotes tab (including an empty repository)
- **GIVEN** the repository has no remote branches (including a newly initialized repository with no local branches, tags, worktrees, or stashes) and the user selects the `Remotes` category tab with an empty search query
- **WHEN** the user clicks the Add remote… button in the empty state
- **THEN** Repository settings opens on Remotes with the Add remote form expanded
