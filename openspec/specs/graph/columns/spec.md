# graph/columns Specification

## Purpose

Defines customizable column visibility, layout alignment, and header presentation for the commit history graph so users can show or hide Branch / Tag, Graph, Commit message, Author, Date / Time, and SHA columns while preserving the clean headerless default layout.

## Requirements

### Requirement: Default commit history preserves the headerless three-column layout

By default, the commit history MUST display only Graph, Commit message, and Date / Time, with branch and tag pills rendered inline before the commit summary and without rendering a table column header row.

#### Scenario: First launch or reset state shows the headerless default
- **WHEN** the user opens a repository with default column settings
- **THEN** the commit history shows Graph, Commit message (with inline branch/tag pills), and Date / Time, and does not display a column header row above the commit rows

### Requirement: Users can toggle six commit history columns from the toolbar or header context menu

The commit history MUST allow users to toggle visibility individually for Branch / Tag, Graph, Commit message, Author, Date / Time, and SHA via both a Columns button in the commit-list toolbar and a right-click context menu on the header area. The toolbar Columns button MUST NOT display a badge or dot when non-default columns are selected. Toggling a column MUST take effect immediately and keep the checklist open so multiple columns can be toggled in one interaction.

#### Scenario: Opening the column checklist from the toolbar button
- **WHEN** the user clicks the Columns button in the commit-list toolbar
- **THEN** a checklist popover opens listing Branch / Tag, Graph, Commit message, Author, Date / Time, and SHA with their current checked states and a Reset action

#### Scenario: Opening the column checklist by right-clicking the header
- **WHEN** the user right-clicks the commit-list toolbar (when headerless) or the sticky column header (when visible)
- **THEN** a context menu opens with checkboxes for all six columns and a Reset to default action

#### Scenario: Toggling multiple columns in one pass
- **WHEN** the user checks Author and then checks SHA in the column checklist
- **THEN** both columns appear immediately in the commit list and the checklist remains open until dismissed by clicking outside or pressing Escape

#### Scenario: Toolbar button shows no customized badge
- **WHEN** the user enables or disables columns away from the default preset
- **THEN** the toolbar Columns button remains visually neutral without a dot or badge indicating a non-default configuration

### Requirement: Sticky column header auto-reveals only when columns are customized

The commit history MUST automatically reveal a compact sticky column header row listing the visible columns whenever the active column set differs from the default three-column preset, and MUST hide that column header row when the active column set matches the default preset.

#### Scenario: Enabling an extra column reveals the sticky header
- **WHEN** the user enables Author from the default three-column layout
- **THEN** a compact sticky column header appears above the commit rows showing Graph, Commit message, Author, and Date / Time aligned with the row cells

#### Scenario: Restoring the default preset collapses the sticky header
- **WHEN** the user selects Reset to default (or manually restores the default three columns)
- **THEN** the sticky column header disappears and the commit history returns to the headerless three-column layout

### Requirement: Branch / Tag column relocates ref pills into a dedicated left rail

When the Branch / Tag column is disabled, priority ref pills and any trailing `+N` overflow badge MUST render inline inside an overflow-protected message cell so the commit summary remains visible and pills never cross into Date / Time or SHA. When enabled, the column MUST cap visible pills by width (`< 180px` → 1, `180–279px` → 2, `>= 280px` → 3) with `+N` anchored at the leading (left) edge so it stays stationary while hovering or focusing the cell expands the capped pill(s) rightward within a bounded overlay (`max-w-[min(520px,65vw)]`, per-pill `max-w-[min(460px,55vw)]` over an opaque pill backdrop), with native `title` fallback alongside the bounded hover-expand and `+N` popover.

#### Scenario: Enabling Branch / Tag moves pills into the left column
- **WHEN** the user enables the Branch / Tag column
- **THEN** branch, tag, detached HEAD, worktree, and any `+N` overflow pill render in the leftmost Branch / Tag column, the Graph column shifts right of it, and Commit message renders only the commit summary

#### Scenario: Hovering a truncated pill in Branch / Tag reveals the full badge
- **WHEN** a branch or tag pill is wider than the Branch / Tag column and the user hovers over or focuses the cell
- **THEN** `+N` remains stationary at the leading (left) edge while the capped visible pill(s) expand rightward within a bounded overlay (`max-w-[min(520px,65vw)]`, per-pill `max-w-[min(460px,55vw)]`) over an opaque pill backdrop to reveal their full name(s) (with native `title` fallback alongside the bounded hover-expand and `+N` popover)

#### Scenario: Dedicated Branch / Tag column stays bounded on hover or focus
- **WHEN** a commit carries many refs (such as 12+ tags) in the Branch / Tag column and the user hovers over or focuses the cell
- **THEN** `+N` stays anchored at the leading edge and clickable, only the width-capped priority pill(s) expand within the bounded `min(520px, 65vw)` strip, and uncapped ref lists never spill across Commit message, Author, Date / Time, or SHA

#### Scenario: Inline mode protects commit summary and Date / Time from ref overflow
- **WHEN** the Branch / Tag column is disabled and a commit carries many refs (such as 10+ tags and a worktree badge)
- **THEN** only the highest-priority pills plus `+N` render inline, the message cell clips any excess width, the commit summary stays visible with truncation, and pills never overlap Date / Time or SHA

#### Scenario: Disabling Branch / Tag returns pills inline
- **WHEN** the user disables the Branch / Tag column
- **THEN** the dedicated Branch / Tag column is removed and priority ref pills (plus any `+N` overflow badge) render inline before the commit summary again

### Requirement: Hiding the Graph column suppresses graph visuals while keeping all row types aligned

When the Graph column is disabled, the commit history MUST NOT render the lane canvas, graph resize handle, node hover card, or stash graph markers, and all row types (commit, WIP, stash, stash-context, and stash-fallback) MUST align cleanly across the remaining visible columns. When Commit message is hidden, WIP and stash rows MUST retain accessible names and show a compact row badge (or count-only badge in a narrow SHA-only column) instead of only placeholder dashes.

#### Scenario: Unchecking Graph hides canvas and markers without breaking row alignment
- **WHEN** the user unchecks the Graph column
- **THEN** the swimlane canvas, graph resize handle, node hover cards, and stash graph markers are hidden, and commit, WIP, and stash rows align under the remaining visible column headers

#### Scenario: Actionable WIP and stash rows stay labeled when Commit message is hidden
- **WHEN** the user hides Commit message so only Branch / Tag, Author, or SHA remains visible
- **THEN** WIP and stash rows retain their accessible names and display a compact badge in the first visible column (or a count-only badge for stash fallback in a SHA-only view)

### Requirement: At least one column must remain visible

The commit history MUST prevent the user from unchecking the last remaining visible column so the commit list can never become empty of columns.

#### Scenario: Attempting to uncheck the sole visible column
- **WHEN** only one column remains checked in the column checklist
- **THEN** that column's toggle is disabled and cannot be unchecked

### Requirement: Column preferences persist across sessions and can be reset in one click

Column visibility, the `Show time` Date / Time display option, and user-resized column widths MUST persist across application restarts and repository switches. Reset to default MUST stay enabled whenever visibility, `Show time`, or any saved column width differs from defaults, and clicking it MUST restore default visibility (`Graph`, `Commit message`, `Date / Time`), turn `Show time` off, and restore default widths.

#### Scenario: Custom columns survive reload
- **WHEN** the user enables Author and SHA and restarts GitLane
- **THEN** Author and SHA remain visible with their saved widths

#### Scenario: Reset stays enabled when only a saved column width differs from defaults
- **WHEN** the user resizes Date and then restores the default three visible columns
- **THEN** Reset remains enabled until clicked, and clicking Reset restores the default Date width

#### Scenario: Reset stays enabled when only Show time differs from default
- **WHEN** the user enables `Show time` while keeping the default three visible columns and default widths
- **THEN** Reset remains enabled until clicked, and clicking Reset turns `Show time` back off

#### Scenario: Reset to default restores the initial three-column layout
- **WHEN** the user clicks Reset to default while viewing customized columns
- **THEN** visibility resets to Graph, Commit message, and Date / Time, `Show time` resets to off, the sticky column header hides, and inline ref pills are restored

### Requirement: Date / Time column displays the year for commits outside the current local year

The commit history Date / Time column MUST format commit and stash-context timestamps using the user's local timezone and active locale: timestamps in the current local calendar year MUST display a compact month-and-day label without a year, while timestamps in any other calendar year MUST include the four-digit year. Out-of-range or non-finite timestamps MUST degrade safely without throwing.

#### Scenario: Current-year commit shows compact month and day
- **WHEN** the commit history renders a commit or stash-context row whose timestamp falls in the current local calendar year
- **THEN** the Date / Time cell displays the localized month and day without a year (for example, `Jun 22` in English or `6月22日` in Simplified Chinese)

#### Scenario: Previous-year commit includes the year
- **WHEN** the commit history renders a commit or stash-context row whose timestamp falls in a different local calendar year than today
- **THEN** the Date / Time cell displays the localized date including the year (for example, `Jun 22, 2024` in English or `2024年6月22日` in Simplified Chinese)

#### Scenario: Year boundary follows local timezone rather than UTC
- **WHEN** a commit timestamp occurs on December 31 or January 1 across a UTC day boundary
- **THEN** whether the year is shown matches the calendar year of the formatted date in the user's local timezone

### Requirement: Date / Time cell exposes the full commit timestamp on hover and contains overflow in custom layouts

When a commit or stash-context row has a valid timestamp, its Date / Time cell MUST expose the full localized date and time (including year, month, day, hour, and minute) via a native tooltip (`title`). In custom column layouts, the default Date / Time column width MUST fit year-bearing localized dates without clipping, and narrower user-resized widths MUST clip overflow inside the Date / Time cell rather than bleeding into adjacent columns.

#### Scenario: Hovering a commit date cell reveals the full timestamp tooltip
- **WHEN** the commit history renders a commit or stash-context row with a valid timestamp
- **THEN** the Date / Time cell has a `title` attribute containing the localized full date and time

#### Scenario: Invalid timestamp omits the tooltip
- **WHEN** a commit or stash-context row has an out-of-range or non-finite timestamp
- **THEN** the Date / Time cell does not attach an invalid-date tooltip string

#### Scenario: Custom column layout contains narrowed Date / Time cells
- **WHEN** custom columns are active and the Date / Time column is narrower than a year-bearing date string
- **THEN** the Date / Time cell clips or truncates its content within its own column bounds without overlapping neighboring columns

### Requirement: Commit node hover card displays the full commit timestamp

When the commit node hover card is shown for a commit with a valid timestamp, it MUST display the full localized commit date and time alongside the author details while continuing to clamp cleanly within the viewport.

#### Scenario: Hovering a commit node shows author details and full commit timestamp
- **WHEN** the user hovers over a commit node that renders the node hover card
- **THEN** the hover card displays the author name, full email, and localized full commit date and time (including year, month, day, hour, and minute)

### Requirement: Date / Time column supports optional time-of-day display

The commit history MUST allow users to toggle whether the Date / Time column displays the commit time of day alongside the date via a persisted `Show time` option in the column checklist (both the toolbar popover and header context menu). The option MUST default to off, MUST be disabled while the Date / Time column is hidden, and MUST be restored to off by Reset to default.

#### Scenario: Enabling Show time appends localized hour and minute to commit dates
- **WHEN** the user checks `Show time` in the column checklist while the Date / Time column is visible
- **THEN** commit and stash-context rows display the localized time of day alongside the date (including the year for non-current years) in the user's local timezone

#### Scenario: Show time is disabled while Date / Time column is hidden
- **WHEN** the user unchecks the Date / Time column in the column checklist
- **THEN** the `Show time` toggle is disabled and cannot be interacted with until Date / Time is re-enabled

#### Scenario: Show time preference persists across restarts and resets to default
- **WHEN** the user enables `Show time` and restarts GitLane
- **THEN** `Show time` remains enabled
- **AND** clicking Reset to default turns `Show time` back off

### Requirement: Dragging column resize handles previews smoothly and commits on release

Dragging any resizable graph column edge (Branch / Tag, Graph, Author, Date / Time, or SHA) MUST update the visual column width smoothly during the drag without persisting intermediate values on every pointer move, and MUST commit and persist the final clamped width once when the pointer is released. Pressing Escape during a drag MUST cancel the drag and restore the starting width. Keyboard arrow resizing MUST continue to apply immediately per keypress.

#### Scenario: Dragging a column edge updates visually and persists once on release
- **WHEN** the user drags the Author column resize handle across multiple pointer-move events and releases the pointer
- **THEN** the column width previews smoothly during the drag and commits the final clamped width once on pointer release

#### Scenario: Pressing Escape cancels an in-progress column resize drag
- **WHEN** the user starts dragging a column resize handle and presses Escape before releasing
- **THEN** the column returns to its width before the drag started and no width change is persisted

#### Scenario: Keyboard resizing remains immediate
- **WHEN** the user focuses a column resize handle and presses ArrowLeft or ArrowRight (with or without Shift)
- **THEN** the column width steps immediately and persists as before

### Requirement: Commit rows cap visible ref pills by priority and collapse excess into a +N overflow badge

A commit row MUST display at most a bounded number of highest-priority ref badges directly on the row, ordered as detached HEAD, current branch, other local branches, remote-tracking branches, tags, and detached worktrees. Any remaining refs or worktrees beyond that cap MUST collapse into a single clickable `+N` badge displaying the exact hidden count.

#### Scenario: Commit within the visible pill cap renders without an overflow badge
- **WHEN** a commit has no more refs and detached worktrees than the visible cap
- **THEN** all badges render directly on the row and no `+N` overflow badge is shown

#### Scenario: Commit exceeding the visible pill cap shows priority pills and exact +N count
- **WHEN** a commit has a checked-out branch, 12 tags, and a detached worktree exceeding the visible cap
- **THEN** the checked-out branch and highest-priority tag(s) remain visible on the row and a `+N` badge displays the exact count of hidden badges

### Requirement: Clicking the +N overflow badge opens an interactive grouped ref popover

Clicking a commit row's `+N` overflow badge MUST open a floating popover anchored near the trigger and clamped within the viewport, listing all refs and detached worktrees on that commit grouped into Branches, Tags, and Worktrees sections. Every pill inside the popover MUST preserve its native interactions and the popover MUST bound tall lists with vertical scrolling and dismiss on Escape or outside click.

#### Scenario: Opening the overflow popover displays grouped sections
- **WHEN** the user clicks the `+N` badge on a commit row
- **THEN** a popover opens showing all branches, tags, and detached worktrees for that commit under Branches, Tags, and Worktrees headings without selecting or triggering a row click

#### Scenario: Popover pills preserve checkout, drag, and context menu interactions
- **WHEN** the user double-clicks a branch pill, drags a branch pill onto another commit/ref, or right-clicks a branch, tag, or worktree pill inside the overflow popover
- **THEN** the corresponding checkout, drag-and-drop operation, or context menu triggers identically to an inline pill

#### Scenario: Overflow popover scrolls long lists and dismisses cleanly
- **WHEN** a commit carries more than 20 refs and the user opens the `+N` popover, or presses Escape / clicks outside the popover
- **THEN** the popover body scrolls vertically within a bounded height without clipping off-screen, and pressing Escape or clicking outside closes the popover
