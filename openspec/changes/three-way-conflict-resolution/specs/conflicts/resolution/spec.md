# Spec Delta: conflicts/resolution

## ADDED Requirements

### Requirement: Three-way conflict view defaults to Yours, Result, and Theirs columns

When opening a text conflict file, GitLane MUST default to a three-column merge view showing Yours (current) on the left, an editable Result in the center, and Theirs (incoming) on the right, with an option to switch to Inline mode. Vertical scrolling across the three columns MUST stay synchronized, and side labels MUST reflect rebase inversion where applicable.

#### Scenario: Opening a text conflict shows three aligned columns
- **GIVEN** an active merge with an unresolved text conflict file
- **WHEN** the user opens that file in the conflict workspace
- **THEN** GitLane displays the three-column merge view by default with Yours on the left, Result in the center, and Theirs on the right, and scrolls to the first unresolved conflict

#### Scenario: Switching between Three-way and Inline preserves decisions
- **GIVEN** the user has accepted a side for Conflict 1 in Three-way mode
- **WHEN** the user switches the editor mode to Inline and back to Three-way
- **THEN** Conflict 1 retains its recorded resolution in both modes

#### Scenario: Rebase labels reflect inverted sides
- **GIVEN** an active rebase stopped on a text conflict
- **WHEN** the user opens the conflicted file in Three-way mode
- **THEN** the left column is labeled as the branch being rebased onto (ours) and the right column is labeled as the user's replayed commit (theirs)

### Requirement: Conflict stage reads supply Base, Ours, and Theirs safely

For an unmerged text conflict, GitLane MUST read the index's common-ancestor (stage 1), ours (stage 2), and theirs (stage 3) blobs alongside the worktree file using read-only repository access. Any stage that is binary, invalid UTF-8, or exceeds the 8 MiB text size cap MUST fall back to whole-file conflict handling instead of corrupting the file, and missing stage data (such as add/add conflicts or older remote agents) MUST degrade gracefully without failing to open the conflict.

#### Scenario: Standard three-way merge exposes ancestor and both branch versions
- **GIVEN** an unmerged text file whose index contains stage 1 (base), stage 2 (ours), and stage 3 (theirs)
- **WHEN** GitLane loads the conflicted file
- **THEN** all three stage texts are available to classify non-conflicting changes, render word-level diffs, and display the Base view

#### Scenario: Add/add conflict with no common ancestor loads cleanly
- **GIVEN** an unmerged text file added independently on both branches (no index stage 1)
- **WHEN** GitLane loads the conflicted file
- **THEN** the file opens in the three-way editor with an empty Base and both sides shown as conflicting additions

#### Scenario: Oversized or binary stage blob routes to whole-file picker
- **GIVEN** an unmerged path whose stage 2 or stage 3 blob exceeds 8 MiB or contains NUL bytes
- **WHEN** GitLane loads the conflicted file
- **THEN** GitLane routes the file to the whole-file side picker instead of rendering truncated or lossy text

### Requirement: Non-conflicting hunks can be applied in one click

When three-way stage data is available, GitLane MUST distinguish non-conflicting changes (modified by only one branch relative to Base) from true conflicts (modified differently by both branches) and provide an Apply non-conflicting action that merges every pending non-conflicting change into Result without deciding true conflicts.

#### Scenario: Apply non-conflicting merges one-sided changes only
- **GIVEN** a conflicted file containing two non-conflicting changes (one left-only, one right-only) and two true conflicts
- **WHEN** the user clicks Apply non-conflicting
- **THEN** both non-conflicting changes are applied into Result, the two true conflicts remain unresolved for manual choice, and the Apply non-conflicting control reflects that no non-conflicting changes remain

#### Scenario: Per-hunk accept and ignore on non-conflicting changes
- **GIVEN** a conflicted file with a pending left-only non-conflicting hunk
- **WHEN** the user clicks accept or ignore in the left gutter for that hunk
- **THEN** Result either inserts or omits only that hunk while leaving all other hunks unchanged

### Requirement: Per-hunk and whole-side resolution actions update Result immediately

In the three-way view, each conflict hunk MUST offer gutter controls to accept Yours, accept Theirs, ignore a side, keep Both, or undo its decision, and the toolbar MUST offer Accept All Left and Accept All Right actions. No resolution MAY be written to disk or staged until the user explicitly stages the file.

#### Scenario: Accepting a side updates Result without staging
- **GIVEN** an unresolved conflict hunk in Three-way mode
- **WHEN** the user clicks the left accept arrow for that hunk
- **THEN** Result replaces the conflict slot with Yours for that hunk, marks the hunk resolved, and leaves the worktree file and Git index unchanged until staged

#### Scenario: Accept All Left resolves every unresolved conflict to Yours
- **GIVEN** a file with three unresolved conflict hunks
- **WHEN** the user clicks Accept All Left
- **THEN** every conflict hunk resolves to Yours in Result and the file becomes ready to stage

### Requirement: Optional Base ancestor view reveals common ancestor context

GitLane MUST provide a toggleable Base view that displays the common-ancestor (stage 1) text for the focused conflict so the user can see what each branch changed relative to the merge base.

#### Scenario: Toggling Base shows ancestor lines for the focused conflict
- **GIVEN** a conflicted file with stage 1 ancestor content open in Three-way mode
- **WHEN** the user enables the Base toggle
- **THEN** GitLane displays the common-ancestor lines for the currently focused conflict and updates them when navigating to another conflict

#### Scenario: Add/add conflict indicates absence of a common ancestor
- **GIVEN** a conflicted file with no stage 1 ancestor
- **WHEN** the user enables the Base toggle
- **THEN** the Base strip clearly states that the file has no common ancestor

### Requirement: Conflict panes display word-level inline diff highlights

Conflict lines in the three-way view MUST highlight changed words and tokens within paired lines (compared against Base when present, or against the opposite side otherwise) rather than tinting entire lines uniformly, while preserving syntax coloring.

#### Scenario: Single-token conflict highlights only the differing token
- **GIVEN** a conflict where Yours has `Hour | undefined` and Theirs has `Hour | null`
- **WHEN** the file is rendered in Three-way mode
- **THEN** `undefined` and `null` carry distinct inline word-diff highlight marks over their syntax colors while the unchanged prefix stays lightly tinted

### Requirement: Center Result pane supports direct inline editing

The user MUST be able to edit the center Result pane directly—both inside conflict regions and on surrounding lines in the same file—while keeping per-hunk Undo available for decided hunks and refusing to stage stale edits if the file changed on disk outside GitLane.

#### Scenario: Manual edit in Result combines both sides
- **GIVEN** a conflict hunk in Three-way mode
- **WHEN** the user edits the hunk text directly inside Result to combine elements from Yours and Theirs
- **THEN** the hunk is marked resolved with the edited text, and staging writes that exact merged content to disk via the Git write path

#### Scenario: Editing a context line outside a conflict hunk is preserved on stage
- **GIVEN** a conflicted file where resolving Conflict 1 requires adjusting an import line above the conflict
- **WHEN** the user edits that import line directly in Result and stages the file after resolving all conflicts
- **THEN** the staged file includes both the resolved conflicts and the edited import line

#### Scenario: External edit on disk invalidates stale decisions before staging
- **GIVEN** the user has edited Result in-app and an external tool modifies the conflicted worktree file on disk
- **WHEN** the user attempts to stage the file
- **THEN** GitLane detects the changed file before writing, refuses to overwrite the external edit silently, and refreshes the conflict state

### Requirement: Staging a conflicted file advances to the next unresolved file

When Auto-next file is enabled (the default), staging a conflicted file MUST automatically select the next remaining unresolved file in the conflict list. The user MUST still be able to click any already-resolved file in the list to inspect its staged result or unstage it, and MUST be able to collapse the conflicted files sidebar into a compact header file switcher to maximize three-column width.

#### Scenario: Staging advances to the next unresolved file
- **GIVEN** three conflicted files where file 1 is open and files 2 and 3 remain unresolved
- **WHEN** the user clicks Mark resolved & next on file 1
- **THEN** file 1 is staged and selection automatically moves to file 2

#### Scenario: Collapsing the file sidebar preserves file switching
- **GIVEN** the conflict workspace is open with multiple conflicted files
- **WHEN** the user collapses the conflicted files sidebar
- **THEN** the three-way merge editor expands across the full workspace width and the header displays a compact file switcher showing the active file and remaining unresolved count

### Requirement: Conflict workspace can be minimized to browse the repository and resumed anytime

While a conflict operation is active, the user MUST be able to leave the conflict workspace via a Browse repo action to inspect commit history, branch graphs, commit diffs, and working changes without aborting the operation or losing in-progress draft decisions. While minimized, GitLane MUST display a persistent conflict banner with a Resume resolving action and surface Resolve triggers on conflicted files in the Changes inspector.

#### Scenario: Minimizing conflict workspace allows browsing commit history
- **GIVEN** an active merge with two unresolved files and unsaved hunk picks in file 1
- **WHEN** the user clicks Browse repo
- **THEN** GitLane displays the normal repository workspace with a persistent Merge in progress banner showing the remaining unresolved file count and a Resume resolving button

#### Scenario: Resuming conflict workspace restores draft decisions
- **GIVEN** the user minimized the conflict workspace after making unsaved hunk picks in file 1 and inspected a commit on the history graph
- **WHEN** the user clicks Resume resolving in the banner (or Resolve on a conflicted file in Changes)
- **THEN** GitLane returns to the conflict workspace with the unsaved draft choices for file 1 intact

#### Scenario: Starting a new conflict operation opens the workspace again
- **GIVEN** the user had minimized an earlier conflict operation that subsequently ended
- **WHEN** a later merge, rebase, cherry-pick, revert, or stash apply encounters conflicts
- **THEN** GitLane opens the conflict workspace automatically rather than keeping it minimized
