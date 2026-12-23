## ADDED Requirements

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
