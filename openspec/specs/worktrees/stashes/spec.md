## Purpose

Lets a selected stash show every file git stored in that snapshot — tracked worktree edits, index-only edits, and untracked files — so inspect, review, and restore match what apply would put back.

## Requirements

### Requirement: Stash file list includes the full stored snapshot

When the user selects a stash, GitLane MUST list every path that applying that stash would restore. The list MUST include tracked worktree changes against the stash base, paths present only in the stash index parent, and untracked files stored on the optional third parent. A stash created without untracked files MUST still list its tracked (and index-only) paths. Ordinary commits MUST keep first-parent-only file lists.

#### Scenario: Untracked file stored in the stash appears in the inspector
- **WHEN** the user selects a stash that captured a modified tracked file and an untracked file
- **THEN** the changed-files list includes both paths and the count includes both

#### Scenario: Stash without a third parent stays tracked-only
- **WHEN** the user selects a stash that has no untracked parent
- **THEN** the list still shows the tracked snapshot and does not invent untracked rows

#### Scenario: Index-only path is listed
- **WHEN** the user selects a stash whose index parent differs from the base on a path that the worktree parent does not
- **THEN** that path appears in the changed-files list

#### Scenario: Inspecting a normal commit is unchanged
- **WHEN** the user selects a non-stash commit, including a merge commit
- **THEN** the file list remains the diff against that commit's first parent

### Requirement: Stash untracked files are reviewable as untracked

Untracked paths that belong to a stash MUST use the untracked status the working-tree list already uses. Opening the file MUST show the stored contents as an addition against an empty base. Stacked review of that stash MUST include those paths.

#### Scenario: Untracked stash file opens as a full addition
- **WHEN** the user opens an untracked path from a selected stash
- **THEN** the diff shows the stored file as added content and the file is marked untracked

#### Scenario: Review all includes untracked stash files
- **WHEN** the user starts stacked review from a stash whose snapshot includes untracked paths
- **THEN** those paths appear in the review alongside the tracked changes

### Requirement: Restore from a stash uses the snapshot that stored the path

Restoring a path from a selected stash MUST write the blob git stored for that path, including when the path exists only on the untracked parent. GitLane MUST NOT fail solely because the path is absent from the stash worktree tree. Restore of a tracked stash path MUST keep current worktree-only (not staged) behavior.

#### Scenario: Restore an untracked stash file
- **WHEN** the user restores a path that the selected stash stored only as untracked
- **THEN** the worktree contains that file's stashed contents and the path is not staged by the restore

#### Scenario: Restore a tracked stash file
- **WHEN** the user restores a tracked path from a selected stash
- **THEN** the worktree matches the stash worktree blob for that path and the restore does not stage it

### Requirement: A failed stash or worktree read on open is shown as unavailable

When opening a repository fails to read its stashes, worktrees, remotes, forge or operation
state, the affected section SHALL be marked unavailable, as a failed refresh marks it. It
SHALL never be shown as empty.

#### Scenario: Stash list fails while opening
- **WHEN** `list_stashes` fails as the repository opens
- **THEN** the navigator's Stashes section says the stash list is unavailable, not that there are no stashes

#### Scenario: A later read succeeds
- **WHEN** the next refresh reads the stashes successfully
- **THEN** the unavailable mark is cleared and the stashes are listed

### Requirement: Creating a stash stays one step

Stashing all changes from the toolbar, the Stash shortcut, or the WIP row menu SHALL create the stash immediately, labelled with Git's default `WIP on <branch>: <sha> <subject>`, without asking for a name.

#### Scenario: Shortcut stashes at once
- **WHEN** the working tree has changes and the user presses the Stash shortcut
- **THEN** a stash labelled `WIP on <branch>: …` is created and no dialog or field is shown

### Requirement: A stash can be renamed in place from its row

Each stash row in the graph and in the branch navigator SHALL show a rename control while the row is hovered or keyboard-focused. The stash context menu SHALL offer Rename. Either SHALL turn that row's label into an editable field pre-filled with the stash's name, without the `On <branch>: ` or `WIP on <branch>: ` prefix, and with the text selected.

#### Scenario: Hover reveals the rename control
- **WHEN** the pointer rests on a stash row in the graph
- **THEN** a rename control appears on that row, and it is not shown on rows that are not hovered or focused

#### Scenario: Pencil opens the inline field
- **WHEN** the user clicks the rename control on stash `WIP on main: 1a2b3c4 Fix header`
- **THEN** the row shows an editable field containing `1a2b3c4 Fix header`, fully selected, with `On main:` shown as a fixed lead-in

#### Scenario: Context menu opens the same field
- **WHEN** the user right-clicks a stash and chooses Rename
- **THEN** that stash's row shows the same inline field

### Requirement: Inline rename saves only on confirm

Pressing Enter with a non-empty, changed name SHALL rename the stash. Pressing Escape, moving focus away, or confirming an empty or unchanged name SHALL close the field and change nothing.

#### Scenario: Enter saves
- **WHEN** the user types `hotfix-1244 to verify` in the field of a stash on `main` and presses Enter
- **THEN** the stash is listed as `On main: hotfix-1244 to verify` in the graph and the navigator

#### Scenario: Clicking away cancels
- **WHEN** the user edits the name and then clicks elsewhere
- **THEN** the field closes and the stash keeps its previous name

#### Scenario: Empty name is ignored
- **WHEN** the user clears the field and presses Enter
- **THEN** the field closes and the stash keeps its previous name

### Requirement: The new name is stored as Git labels a named stash

A renamed stash SHALL be labelled `On <branch>: <name>`, using the branch from its previous label, with the name trimmed and line breaks replaced by spaces. If the previous label has no branch prefix, the label SHALL be the name alone. The name SHALL be treated as text only, never as a Git option.

#### Scenario: Name that looks like an option
- **WHEN** the user renames a stash on `main` to `--all`
- **THEN** the stash is labelled `On main: --all` and no other stash or file changes

### Requirement: Renaming preserves the stash content

A renamed stash SHALL restore exactly the same tracked, index and untracked changes as before, SHALL keep the same base commit and graph position, and SHALL keep its timestamp. The stash list SHALL contain the same number of entries before and after. The renamed stash SHALL become the newest stash entry.

#### Scenario: Apply after rename
- **WHEN** the user renames a stash and then applies it
- **THEN** the working tree receives the same changes, including untracked files, that applying it before the rename would have produced

#### Scenario: Graph position is unchanged
- **WHEN** the user renames a stash shown in the graph
- **THEN** its marker stays attached to the same base commit at the same time position

#### Scenario: Renamed stash moves to the top of the list
- **WHEN** the user renames the oldest of three stashes
- **THEN** the navigator still lists three stashes and the renamed one is first

### Requirement: A failed rename never loses the stash

If any step of a rename fails, the original stash SHALL remain with its content intact, the row SHALL show its previous name, and the user SHALL see the error. Renaming a stash that no longer exists SHALL fail without changing any other stash.

#### Scenario: Stash dropped elsewhere before rename
- **WHEN** the stash was dropped from a terminal after the field opened and the user presses Enter
- **THEN** GitLane reports that the stash no longer exists and every other stash is unchanged
