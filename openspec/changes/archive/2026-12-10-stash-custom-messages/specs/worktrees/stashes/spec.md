# Spec Delta

## ADDED Requirements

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
