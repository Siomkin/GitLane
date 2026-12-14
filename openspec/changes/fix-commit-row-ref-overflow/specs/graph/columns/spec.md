## MODIFIED Requirements

### Requirement: Branch / Tag column relocates ref pills into a dedicated left rail

When the Branch / Tag column is disabled, priority ref pills and any `+N` overflow badge MUST render inline inside an overflow-protected message cell so the commit summary remains visible and pills never cross into Date / Time or SHA. When enabled, those pills MUST render strictly within the Branch / Tag column without expanding across sibling columns on hover or focus.

#### Scenario: Enabling Branch / Tag moves pills into the left column
- **WHEN** the user enables the Branch / Tag column
- **THEN** branch, tag, detached HEAD, worktree, and any `+N` overflow pill render in the leftmost Branch / Tag column, the Graph column shifts right of it, and Commit message renders only the commit summary

#### Scenario: Hovering a truncated pill in Branch / Tag reveals the full badge
- **WHEN** a single branch or tag pill is wider than the Branch / Tag column and the user hovers over or focuses it
- **THEN** the full ref name remains accessible via its tooltip (and via the `+N` overflow popover when collapsed) without expanding across adjacent columns

#### Scenario: Dedicated Branch / Tag column stays bounded on hover or focus
- **WHEN** a commit carries more refs than fit in the Branch / Tag column and the user hovers over or focuses the cell
- **THEN** the ref strip remains clipped within the Branch / Tag column bounds and does not expand across Graph, Commit message, Author, Date / Time, or SHA

#### Scenario: Inline mode protects commit summary and Date / Time from ref overflow
- **WHEN** the Branch / Tag column is disabled and a commit carries many refs (such as 10+ tags and a worktree badge)
- **THEN** only the highest-priority pills plus `+N` render inline, the message cell clips any excess width, the commit summary stays visible with truncation, and pills never overlap Date / Time or SHA

#### Scenario: Disabling Branch / Tag returns pills inline
- **WHEN** the user disables the Branch / Tag column
- **THEN** the dedicated Branch / Tag column is removed and priority ref pills (plus any `+N` overflow badge) render inline before the commit summary again

## ADDED Requirements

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
