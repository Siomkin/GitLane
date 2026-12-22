## ADDED Requirements

### Requirement: Diff lines render language-aware syntax highlighting under word-level diff marks

Text diff views (single-file unified and split diffs, Include review, file history, compare, stacked review, and pull request diffs) SHALL apply language-aware syntax highlighting derived from the file's path or filename, preserving word-level diff highlights on top of syntax colors. Files with unrecognized extensions SHALL fall back cleanly to the generic tokenizer.

#### Scenario: Known language file highlights syntax tokens and word changes together
- **WHEN** the user opens a diff for a TypeScript file (`forecast.ts`) with a modified line
- **THEN** keywords, types, strings, numbers, and comments render in their language syntax colors in both unified and split views
- **AND** changed words on paired removed/added lines remain highlighted on top of the syntax colors

#### Scenario: Unknown extension falls back to generic tokenization
- **WHEN** the user opens a diff for a file with an unrecognized extension (`notes.custom`)
- **THEN** the diff renders without error using the generic tokenizer

### Requirement: Hunk headers use neutral framing and Full file mode labels contiguous change runs

Diff hunk headers SHALL use neutral surface styling aligned with the diff palette rather than violet styling, showing the monospace hunk range, a compact changed-line chip, and the right-aligned staging action when available. In `Full file` mode (where `@@` headers are hidden), each contiguous run of changed lines SHALL render a compact in-flow run label so change blocks remain visually bounded against dimmed context.

#### Scenario: Changes mode renders neutral hunk headers
- **WHEN** the user views a text diff in `Changes` mode
- **THEN** each hunk header renders on a neutral tinted strip with muted monospace range text, a compact changed-line chip, and a right-aligned `Stage hunk` or `Unstage hunk` action when staging is available

#### Scenario: Full file mode displays in-flow labels for each changed run
- **WHEN** the user views a text diff in `Full file` mode with multiple separated change blocks
- **THEN** unchanged context lines are visually dimmed
- **AND** each contiguous changed block displays an in-flow label identifying its ordinal position, added/removed counts, and line range without showing raw `@@` hunk headers

### Requirement: Focused difference navigation highlights the active header until dismissed

When the user navigates to a hunk or change run using difference navigation (or initial difference landing), the active block's header row SHALL display a flush active highlight (accent wash, top accent rule, and inline ordinal label such as `Hunk 2 of 3` or `Change 2 of 3`) while keeping code rows flush and vertically aligned. The highlight SHALL move when stepping and SHALL clear when manually scrolling away.

#### Scenario: Stepping to the next difference highlights the target block header
- **WHEN** the user clicks Next difference or presses the next-difference shortcut in a diff with three hunks
- **THEN** the target hunk scrolls into view and its header displays the flush active highlight with a `Hunk 2 of 3` label while code lines remain vertically aligned with surrounding hunks

#### Scenario: Manual scroll away clears the active header highlight
- **GIVEN** a hunk header currently displays the active highlight after difference navigation
- **WHEN** the user manually scrolls the diff far enough that the focused hunk leaves the viewport
- **THEN** the active header highlight clears without snapping the scroll position back

### Requirement: Split diff displays framed pane headers while preserving the Include gutter

Single-file split diffs SHALL display framed pane headers above the left (before/old) and right (after/new) columns using the diff deletion and addition tint families, each with a `−` / `+` badge, title, optional monospace subtitle, and changed-line chip. The conflict incoming color (`--theirs`) MUST NOT be used in diff pane headers, and Include view SHALL preserve the center gutter between the two headers.

#### Scenario: Working-tree split diff names both sides with line-count chips
- **WHEN** the user opens an unstaged file in Split view
- **THEN** the left pane header uses the deletion tint family with a `−` badge, title, and removed-line chip
- **AND** the right pane header uses the addition tint family with a `+` badge, title, and added-line chip

#### Scenario: Include view keeps the center gutter aligned between framed pane headers
- **WHEN** the user opens a file in Include review in Split view
- **THEN** the left (`HEAD`) and right (`Working tree`) framed pane headers align over their respective code columns with the center difference checkbox and revert gutter preserved between them

### Requirement: Single-file diff consolidates workspace notices into a single status footer

When a single-file review diff has active workspace notices (such as whitespace-ignore disabling hunk staging, whole-file staging restriction, or whole-file size fallback), GitLane SHALL present them in a single compact status footer below the diff with a status icon, combined concise message, and a contextual primary action when applicable, rather than stacking multiple notice bars above the diff.

#### Scenario: Multiple active notices collapse into one footer with an action
- **GIVEN** an unstaged diff has whitespace-ignore active and also fell back from `Full file` due to file size
- **WHEN** the single-file review renders
- **THEN** a single status footer bar appears below the diff summarizing the active notices with a `Show whitespace` action, and no stacked notice bars appear above the diff body

## MODIFIED Requirements

### Requirement: Single-file diff header degrades controls progressively as width narrows

As the single-file diff header narrows, GitLane MUST preserve usability through ordered width tiers: first compacting secondary metadata, shortcut hints, and icon-bearing actions (`Edit`, `Graph`) to icon-only with tooltips, and then moving secondary view controls into an overflow (`…`) menu while keeping primary actions reachable. When difference targets exist, the header SHALL show the `current / total` counter inline in `Full` and `Compact` tiers and hide it in the `Overflow` tier.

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

#### Scenario: Full and Compact widths show the difference position counter inline
- **GIVEN** a single-file diff with three differences is open in the `Full` or `Compact` width tier
- **WHEN** the user is focused on the second difference
- **THEN** the diff header displays `2 / 3` beside the previous/next difference buttons on a single line

#### Scenario: Overflow width hides the counter while keeping navigation buttons single-line
- **GIVEN** a single-file diff is open and narrows into the `Overflow` width tier
- **WHEN** the header adjusts to the available width
- **THEN** the inline `current / total` counter is hidden while previous/next buttons and the `…` overflow menu remain single-line and unclipped
