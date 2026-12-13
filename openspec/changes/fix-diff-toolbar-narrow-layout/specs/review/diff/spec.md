# Spec Delta

## ADDED Requirements

### Requirement: Diff toolbar controls stay single-line and legible at every pane width

Toolbar buttons and segmented controls in diff and inspection headers MUST keep their labels on a single line without vertical wrapping or overlapping text at any pane width, including in CJK locales. Long file names and directory paths in the diff header MUST truncate with an ellipsis rather than compressing or clipping toolbar controls.

#### Scenario: Narrow diff pane in Chinese locale does not wrap button labels
- **GIVEN** the interface language is Chinese (`zh-CN`) and a text diff is open in a narrow center pane (for example with the left branch sidebar pinned)
- **WHEN** the diff header renders its toolbar controls
- **THEN** every visible button and segmented control renders its label on a single line without wrapping or vertical text overlap

#### Scenario: Long file name truncates instead of squeezing toolbar controls
- **GIVEN** a diff is open for a file with a long file name and deep directory path
- **WHEN** the diff header does not have enough width to display both the full path and the toolbar controls
- **THEN** the directory path and file name truncate while toolbar controls remain intact and unclipped

### Requirement: Single-file diff header degrades controls progressively as width narrows

As the single-file diff header narrows, GitLane MUST preserve usability through ordered width tiers instead of squeezing or clipping controls: first compacting secondary metadata, shortcut hints, and icon-bearing action buttons (`Edit`, `Graph`) to icon-only with full tooltips, and then moving secondary view controls into an overflow (`…`) menu while keeping primary actions directly reachable.

#### Scenario: Medium width switches action buttons to icon-only with tooltips
- **GIVEN** a single-file diff is open and the header narrows into the compact width tier
- **WHEN** the header adjusts to the available width
- **THEN** the `Esc` shortcut hint and directory path are hidden, and icon-bearing action buttons (`Edit`, `Graph`) display as icon-only buttons that retain their full accessible names and hover tooltips

#### Scenario: Narrow width moves secondary view controls into an overflow menu
- **GIVEN** a single-file diff is open and the header narrows into the overflow width tier
- **WHEN** the header adjusts to the available width
- **THEN** the secondary view controls (whitespace filter, `Changes | Full file`, `Unified | Split`, and Markdown `Code | Preview` when applicable) are accessible inside a `…` overflow popover menu
- **AND** primary actions (`Edit`, `Graph`, or inline-edit `Revert`, `Save`, `Done`) remain directly accessible in the header without wrapping

#### Scenario: Overflow menu updates diff view settings and dismisses cleanly
- **GIVEN** the single-file diff header is in the overflow width tier and the user opens the `…` overflow menu
- **WHEN** the user changes the diff layout (`Unified` / `Split`), context mode (`Changes` / `Full file`), or whitespace filter inside the menu, or presses `Escape`
- **THEN** the selected diff setting takes effect immediately
- **AND** pressing `Escape` closes the overflow menu without navigating away from the diff view

#### Scenario: Widening the pane restores the full toolbar
- **GIVEN** the single-file diff header is in the compact or overflow tier
- **WHEN** the user widens the window or unpins the sidebar so full width is available again
- **THEN** all toolbar controls return inline with their full labels
