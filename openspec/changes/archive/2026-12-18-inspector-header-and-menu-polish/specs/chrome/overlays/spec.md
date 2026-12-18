# Spec Delta

## ADDED Requirements

### Requirement: Context menu items sit on a uniform inset surface

Every context menu panel SHALL render its items inset within the panel card with rounded row highlights and a single consistent background surface from top to bottom in both light and dark themes.

#### Scenario: Opening a context menu in light or dark theme

- **WHEN** the user opens a commit, branch, file, stash, tag, or worktree context menu
- **THEN** all menu rows are inset inside the rounded panel with rounded hover highlights and no edge-to-edge background seams

### Requirement: Expanded inline submenus use a flat surface with a vertical rail

When an inline submenu row (such as `Copy` or `Reset <branch> to here`) is expanded inside a context menu, its child items SHALL share the same background surface as the menu itself and SHALL be visually grouped by an indented vertical rail aligned with the parent row's icon column. Destructive submenu groups SHALL tint the vertical rail in the danger accent while neutral groups SHALL use a subtle neutral rail.

#### Scenario: Expanding a neutral submenu such as Copy

- **WHEN** the user expands the `Copy` submenu in a commit context menu
- **THEN** the child rows render on the same background surface as the surrounding menu, indented beside a neutral vertical rail aligned under the parent icon, with no separate shaded box or horizontal border seams

#### Scenario: Expanding a destructive submenu at the bottom of a menu

- **WHEN** the user expands `Reset <branch> to here` at the bottom of a commit context menu
- **THEN** the child rows render on the same background surface as the menu beside a rose-tinted vertical rail, and the bottom edge of the menu shows even inset padding with no mismatched background stripe
