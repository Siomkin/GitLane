# changes/file-list Specification

## Purpose

Keeps the changed-files lists in the right-hand inspectors (Working Changes,
the selected commit, and a merged selection) complete and responsive, however
many files a change touches.

## Requirements

### Requirement: Large file lists stay responsive

The changed-files list SHALL keep scrolling, row selection, and re-rendering
responsive when a section holds thousands of files, in both Path and Tree view.
The list SHALL keep in the page only the rows near the visible area, not one
element per file.

#### Scenario: Thousands of untracked files

- **GIVEN** a working tree with 7,500 untracked files spread over thousands of directories
- **WHEN** the user opens the Working Changes inspector in Tree view and scrolls through the Unstaged section
- **THEN** the panel scrolls without visible stalls
- **AND** the page holds only the rows near the visible area, not 7,500 file rows

#### Scenario: Re-sync after an outside change

- **GIVEN** the inspector shows a section with thousands of files
- **WHEN** a change outside the app triggers a working-tree re-sync
- **THEN** the panel updates without freezing the window

### Requirement: Every file stays reachable

The changed-files list SHALL NOT cap or truncate its files. Every file and every
Tree-view folder SHALL stay reachable by scrolling. Section counts, the filter,
folder collapse, and the Stage/Unstage controls SHALL behave as they do for a
short list.

#### Scenario: Scroll to the last file

- **GIVEN** a section with thousands of files
- **WHEN** the user scrolls to the bottom of the inspector
- **THEN** the last file of the section is shown and can be selected

#### Scenario: Sections share one scroll

- **GIVEN** the Working Changes inspector shows both an Unstaged and a Staged section with many files each
- **WHEN** the user scrolls the inspector
- **THEN** the header, the Unstaged section and the Staged section scroll together as one page, as they do today

#### Scenario: Folder Stage action in a large tree

- **GIVEN** a Tree-view section with thousands of files
- **WHEN** the user stages a folder from its header
- **THEN** exactly the files under that folder are staged
- **AND** the folder action is still disabled, with its reason, when a file under it is guarded

### Requirement: Keyboard navigation reaches off-screen rows

Arrow-key navigation in the changed-files list SHALL move the selection to the
next or previous visible file and bring that row into view, even when the row
was outside the rendered area.

#### Scenario: Arrow down past the visible rows

- **GIVEN** a long list with the last visible row selected
- **WHEN** the user presses ↓
- **THEN** the next file is selected
- **AND** the list scrolls so that file's row is visible

### Requirement: Clicking the active changed file closes its diff view

When a single-file diff is open in the center pane, clicking that same active file row again in the right-hand changed-files list SHALL deselect the row, close the diff view, and return to the commit graph without re-fetching the diff. Keyboard focus SHALL remain in the file list, and pressing `Esc` SHALL continue to close the diff as before.

#### Scenario: Toggling a committed file diff closed
- **GIVEN** the user has selected a commit, a multi-commit merged selection, or a multi-commit range and opened a file's diff in the center pane
- **WHEN** the user clicks that same file row again in the changed-files list
- **THEN** the file row is no longer highlighted as active
- **AND** the diff view closes and returns to the commit graph without flashing or re-fetching the diff
- **AND** keyboard focus remains in the file list

#### Scenario: Toggling a working-tree file diff closed in Staging-area view
- **GIVEN** the user opened an unstaged or staged file's diff in the center pane
- **WHEN** the user clicks that same file row again in the same section (Unstaged or Staged)
- **THEN** the row is no longer highlighted as active
- **AND** the diff view closes and returns to the commit graph
- **AND** clicking that row a third time opens its diff again

#### Scenario: Partially staged file switches buckets instead of closing
- **GIVEN** a file appears in both the Unstaged and Staged sections in Staging-area view and its Unstaged diff is open in the center pane
- **WHEN** the user clicks that file's row in the Staged section
- **THEN** the diff switches to the Staged diff and does not close
- **AND** only the Staged row is highlighted as active

#### Scenario: Toggling a working-tree file diff closed in Include view
- **GIVEN** the Working Changes inspector is in Include view and a file's diff is open in the center pane
- **WHEN** the user clicks that same file row again
- **THEN** the row is no longer highlighted as active and the diff view closes back to the commit graph

#### Scenario: Clicking a working file from the graph opens its diff
- **GIVEN** the commit graph is shown in the center pane with the working-tree inspector open
- **WHEN** the user views the Working Changes list and clicks the first file row
- **THEN** no row is highlighted as open while the graph is visible
- **AND** clicking the row opens its diff in the center pane rather than closing anything

#### Scenario: Clicking a changed file while a standalone file or all-files view owns the center pane opens its diff
- **GIVEN** a file was previously selected, and the standalone file viewer or the working-tree all-files view currently owns the center pane
- **WHEN** the user clicks that file's row in the changed-files list
- **THEN** the row opens that file's single-file diff rather than toggling it closed

#### Scenario: Closing a diff keeps the Files tab context intact
- **GIVEN** a commit or the working tree is selected and a changed file's diff is open
- **WHEN** the user clicks that active changed file again to close the diff
- **THEN** the selected commit or working-tree context remains active so the Files tab continues to show the matching commit tree or worktree

#### Scenario: Closing a diff while its load is still in flight
- **GIVEN** the user clicked a changed file and its diff is still loading
- **WHEN** the user clicks that same file row again before the load finishes
- **THEN** the diff closes immediately and the late response does not re-open the diff

### Requirement: Toggle-closing a diff guards unsaved inline edits

When the open diff view holds an unsaved inline edit, clicking the active file row again MUST follow the same dirty-draft protection as other exits: ask for confirmation before discarding the draft, keep the editor open if declined, and refuse to close while a save is in flight.

#### Scenario: Unsaved inline diff edit prompts before closing
- **GIVEN** a working-tree file diff is in inline edit mode with unsaved changes
- **WHEN** the user clicks that active file row again in the Working Changes list
- **THEN** a discard confirmation dialog appears and the diff editor stays open until the user confirms
- **AND** declining keeps the editor open with the draft intact

#### Scenario: Clean inline diff edit closes immediately
- **GIVEN** a working-tree file diff is in inline edit mode with no unsaved changes
- **WHEN** the user clicks that active file row again in the Working Changes list
- **THEN** no confirmation appears and the diff view closes back to the commit graph

#### Scenario: Active save blocks toggle-close
- **GIVEN** an inline diff edit is currently saving to disk
- **WHEN** the user clicks that active file row again
- **THEN** the close is blocked with the still-saving notice and the editor stays open

### Requirement: Working Changes inspector provides an inline display options popover

The Working Changes, Commit, Merged Selection, and Range Selection inspectors SHALL show a compact options trigger displaying the active view (`List` or `Tree`) and a sliders icon, opening an inline popover for **View** (`List` | `Tree`) and **Sort By** (`Path` | `Name`), plus **Group By** and **Order** in Working Changes Staging-area view. Selections SHALL persist across repository switches and restarts; corrupt values MUST degrade safely to defaults.

#### Scenario: Keyboard users can identify the selected display options

- **WHEN** the user navigates the popover by keyboard
- **THEN** each enabled option has visible focus and exposes its group, label, and selected state to assistive technology
- **AND** activating an option updates the selected state within that group

#### Scenario: Defaults apply on first run

- **GIVEN** a fresh installation or no saved working-changes display preferences
- **WHEN** the user views the Working Changes inspector in Staging-area view
- **THEN** the display trigger shows `List`, files sort by `Path`, grouping is `Staged & Unstaged`, and **Unstaged** renders above **Staged**

#### Scenario: Display options persist across repository switches and restarts

- **GIVEN** the user opens the display options popover and selects `Tree`, `Tracked & Untracked`, and `Untracked first`
- **WHEN** the user switches repositories or restarts the app
- **THEN** the trigger still displays `Tree` and the inspector remains in `Tracked & Untracked` with **Untracked** above **Tracked**

#### Scenario: Corrupt persisted display preferences degrade safely

- **GIVEN** persisted UI state contains unrecognized values for view (`fileListView`), changes view (`changesView`), sort, grouping, or section order
- **WHEN** the app restores UI preferences on startup
- **THEN** each unrecognized preference falls back to its default (`List`, `Staging area`, `Path`, `Staged & Unstaged`, `Unstaged first`, `Tracked first`) without error

### Requirement: Sorting by Path or Name applies in List view only

When **View** is `List`, files within every Working Changes section (including `Conflicts`, `Unstaged`, `Staged`, `Tracked`, `Untracked`, and `Include`) SHALL sort by full repo-relative path (`Path`, default) or by case-insensitive file basename with full-path tie-breaking (`Name`). When **View** is `Tree`, directory hierarchy controls ordering and the **Sort By** control in the popover SHALL be disabled.

#### Scenario: Sorting by Name inverts path-ordered rows in List view

- **GIVEN** the Working Changes inspector is in `List` view with files `docs/zebra.md` and `src/alpha.ts` (so `Path` sort renders `docs/zebra.md` before `src/alpha.ts`)
- **WHEN** the user selects `Name` under **Sort By** in the display options popover
- **THEN** `src/alpha.ts` renders before `docs/zebra.md`

#### Scenario: Duplicate basenames tie-break by full path under Name sort

- **GIVEN** the Working Changes inspector is in `List` view with files `src/b/index.ts` and `src/a/index.ts`
- **WHEN** the user selects `Name` under **Sort By** in the display options popover
- **THEN** `src/a/index.ts` renders before `src/b/index.ts`

#### Scenario: Sort By is disabled in Tree view

- **GIVEN** the user opens the display options popover
- **WHEN** the user selects `Tree` under **View**
- **THEN** the trigger label updates to `Tree` and the **Sort By** control becomes disabled

### Requirement: Staging-area view supports Staged & Unstaged and Tracked & Untracked grouping with configurable section order

In Staging-area view, **Group By** SHALL default to `Staged & Unstaged` (**Unstaged** above **Staged**) and offer `Tracked & Untracked` (**Tracked** above **Untracked**, each path once with tri-state include checkboxes). **Order** SHALL swap the top and bottom sections for the active grouping (`Unstaged first` / `Staged first` or `Tracked first` / `Untracked first`). **Conflicts** SHALL always remain above both sections, and **Include** view SHALL keep its single merged list.

#### Scenario: Reordering Staged above Unstaged

- **GIVEN** the Working Changes inspector is in Staging-area view grouped by `Staged & Unstaged` with both unstaged and staged files
- **WHEN** the user selects `Staged first` under **Order** in the display options popover
- **THEN** the **Staged** section renders immediately above the **Unstaged** section

#### Scenario: Switching to Tracked & Untracked grouping

- **GIVEN** the working tree has modified tracked files (some staged or partially staged) and untracked new files
- **WHEN** the user selects `Tracked & Untracked` under **Group By** in the display options popover
- **THEN** the inspector renders a **Tracked** section and an **Untracked** section with each file listed once alongside a tri-state include checkbox
- **AND** the **Order** control displays `Tracked first` and `Untracked first`

#### Scenario: A staged deletion and untracked recreation share one Tracked row

- **GIVEN** a staged deletion and an untracked recreation at the same path
- **WHEN** the user selects `Tracked & Untracked`
- **THEN** that path appears once in **Tracked** with a mixed checkbox and both diffs reachable
- **AND** only untracked paths without a staged change appear in **Untracked**

#### Scenario: Reordering Untracked above Tracked

- **GIVEN** the inspector is grouped by `Tracked & Untracked`
- **WHEN** the user selects `Untracked first` under **Order**
- **THEN** the **Untracked** section renders above the **Tracked** section

#### Scenario: Conflicts and Include view remain intact

- **GIVEN** the user selects `Staged first` or `Tracked & Untracked`
- **WHEN** the repository has merge conflicts or the user switches to **Include** view
- **THEN** the **Conflicts** section still renders above the file sections
- **AND** **Include** view continues to render its single merged file list (honouring `List`/`Tree` and `Sort By`)

### Requirement: Grouped rows preserve navigation, menus, and write protection

Both Tracked and Untracked SHALL preserve keyboard navigation, file and directory context menus, and the Include list’s write protections. Filtering and sorting SHALL retain each row’s checkbox state and diff source.

#### Scenario: Navigate a filtered section behind an overlay

- **GIVEN** a filtered section has three matching files and a stacked review stays open above the working selection
- **WHEN** the user presses ArrowDown twice from the first matching file
- **THEN** the cursor reaches the third matching file in display order without dismissing the overlay

#### Scenario: Open a context menu on a grouped row

- **WHEN** the user opens a file menu in either section
- **THEN** the row stays highlighted by path while its menu is open
- **AND** discard uses the staged source for staged-only rows and the unstaged source for mixed or unstaged-only rows, subject to existing safeguards

#### Scenario: Directory actions stay within their section

- **GIVEN** a Tree directory contains both tracked and untracked files
- **WHEN** the user opens its directory menu in either section
- **THEN** the existing directory actions are available
- **AND** its checkbox affects only filter-matching descendants in that section and is disabled if a targeted path is guarded on either side

### Requirement: Partially staged files keep both diffs reachable in Tracked & Untracked grouping

In `Tracked & Untracked`, a partially staged row SHALL open its unstaged diff first. The `Unstaged | Staged` switcher SHALL preserve separate hunk actions, guard unsaved edits, and keep the row highlighted. It SHALL be hidden during inline editing. Clicking the active row on either side SHALL return to the graph through the existing draft guard.

#### Scenario: Opening and switching diff sides on a partially staged tracked file

- **GIVEN** the Working Changes inspector is in Staging-area view grouped by `Tracked & Untracked` and `src/app.ts` has both staged and unstaged changes
- **WHEN** the user clicks `src/app.ts` in the **Tracked** section
- **THEN** the center pane opens the unstaged diff for `src/app.ts` and shows an `Unstaged | Staged` switcher
- **AND** selecting `Staged` switches the center pane to the staged (HEAD-to-index) diff with per-hunk unstage controls while keeping `src/app.ts` highlighted in **Tracked**

#### Scenario: Clicking the active tracked row closes the diff from either side

- **GIVEN** a partially staged file is open in `Tracked & Untracked` grouping and the user switched the diff switcher to `Staged`
- **WHEN** the user clicks that same active file row in the **Tracked** section
- **THEN** the diff closes back to the commit graph and the row is no longer highlighted

#### Scenario: Inline editing prevents side switching

- **GIVEN** the user is editing a partially staged file inline with unsaved changes
- **WHEN** the editor is visible
- **THEN** the side switcher is absent and declining a request to discard changes keeps the draft open
- **AND** leaving the editor for the same two-sided diff restores the switcher

#### Scenario: Single-side files do not show the partial-stage switcher

- **GIVEN** a file in `Tracked & Untracked` grouping has only unstaged changes (or only staged changes)
- **WHEN** the user clicks that file row
- **THEN** its diff opens without displaying the `Unstaged | Staged` switcher

### Requirement: Working Changes sections can be collapsed and expanded independently

Each Staging-area section header (`Unstaged`, `Staged`, `Tracked`, `Untracked`) SHALL provide an interactive collapse/expand toggle with a chevron indicator and `aria-expanded` state, expanded by default. Collapsing hides the section body while keeping its header, count, and independent bulk control (`Stage all` / `Unstage all` or section checkbox) visible and clickable. Collapse state SHALL persist globally across repo switches and restarts; corrupt values MUST degrade to expanded.

#### Scenario: Collapsing Unstaged reveals Staged immediately

- **GIVEN** the Working Changes inspector shows **Unstaged** above **Staged** with many unstaged files
- **WHEN** the user activates the **Unstaged** section header toggle
- **THEN** the **Unstaged** file list hides while its header, count, and `Stage all` button remain visible
- **AND** the **Staged** section shifts up immediately beneath the collapsed **Unstaged** header

#### Scenario: Bulk action stays independent of header collapse

- **GIVEN** the **Unstaged** section is collapsed and contains unstaged files
- **WHEN** the user clicks `Stage all` on the collapsed **Unstaged** header
- **THEN** all unstaged files are staged and the **Unstaged** section remains collapsed

#### Scenario: Collapse state persists across restarts and repository switches

- **GIVEN** the user collapses **Unstaged** (or **Untracked**) and leaves the sibling section expanded
- **WHEN** the user switches repositories or restarts the app
- **THEN** the collapsed section remains collapsed and the expanded section remains expanded

#### Scenario: Corrupt persisted collapse state degrades safely

- **GIVEN** persisted UI state contains malformed or unknown section collapse entries
- **WHEN** the app restores UI preferences on startup
- **THEN** all sections default to expanded without error

### Requirement: Active file filter temporarily expands collapsed working-changes sections

While the Working Changes file filter query is non-empty, all Staging-area sections SHALL render expanded with their collapse toggles disabled so matching files and empty-match feedback stay visible, while preserving each section's unfiltered total for `matching / total` counts and narrowing guards. Clearing the filter SHALL restore each section's persisted collapse state without mutating it.

#### Scenario: Filtering temporarily expands a collapsed section

- **GIVEN** the **Staged** section is collapsed and contains a file matching `"config"`
- **WHEN** the user opens the Working Changes filter and types `"config"`
- **THEN** the **Staged** section expands to show the matching file and its filtered count
- **AND** the section toggle cannot leave matching rows hidden while the filter is active

#### Scenario: Filtering Tracked & Untracked preserves original section totals

- **GIVEN** the inspector is grouped by `Tracked & Untracked` with 2 tracked files (`src/config.ts`, `src/main.ts`) and 2 untracked files (`tmp/a.log`, `tmp/b.log`)
- **WHEN** the user filters by `"config"`
- **THEN** **Tracked** displays `1 / 2` with its section-wide checkbox hidden
- **AND** **Untracked** remains visible displaying `0 / 2` with the no-filter-match message (not the empty-section message) and its section-wide checkbox hidden

#### Scenario: Clearing the filter restores saved collapse state

- **GIVEN** the **Staged** section was collapsed before the user entered a filter query
- **WHEN** the user clears or closes the filter
- **THEN** the **Staged** section returns to its collapsed state
