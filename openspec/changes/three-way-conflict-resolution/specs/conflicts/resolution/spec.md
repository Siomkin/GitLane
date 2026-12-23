# Spec Delta: conflicts/resolution

## ADDED Requirements

### Requirement: Three-way conflict view defaults to Yours, Result, and Theirs columns

When opening a text conflict file, GitLane MUST by default use a virtualized three-column merge view showing Yours (current) on the left, an editable Result in the center, and Theirs (incoming) on the right. Vertical scrolling across the three columns MUST stay aligned in lockstep, and side labels MUST reflect rebase inversion where applicable.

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

### Requirement: Conflict views are switchable and share decisions

GitLane MUST offer Three-way, Side by side, and Inline views of a text conflict from one menu that marks the current view, MUST remember the last view the user picked, and MUST keep every decision when the view changes. Side by side MUST let the user pick single lines from both sides and edit the resulting output.

#### Scenario: Picking single lines from both sides
- **GIVEN** a conflict with several lines on each side open in Side by side
- **WHEN** the user ticks one line of Yours and one line of Theirs and stages the file
- **THEN** the staged conflict contains exactly those lines, Yours first, each with its original line ending

#### Scenario: Picks carry over to Three-way
- **GIVEN** the user ticked lines of a conflict in Side by side
- **WHEN** the user switches to Three-way
- **THEN** Result shows those lines and the conflict counts as resolved

#### Scenario: Clearing every pick reopens the conflict
- **GIVEN** a conflict resolved by ticked lines
- **WHEN** the user unticks the last one
- **THEN** the conflict is unresolved again

#### Scenario: The view is remembered
- **GIVEN** the user picked Side by side
- **WHEN** another conflict is opened, including after a restart
- **THEN** it opens in Side by side

### Requirement: Conflict stage reads supply Base, Ours, and Theirs safely

For an unmerged text conflict, GitLane MUST read index stages 1 (base), 2 (ours), and 3 (theirs) via read-only repository access, checking special modes and ODB size headers before reading blob bodies. Oversized (> 8 MiB), binary, special-mode, or non-UTF-8 `ours`/`theirs` stages MUST route to whole-file conflict handling; missing or unreadable `base` (or omitted remote-agent stages) MUST degrade cleanly without failing to open the conflict.

#### Scenario: Standard three-way merge exposes ancestor and both branch versions
- **GIVEN** an unmerged text file whose index contains stage 1 (base), stage 2 (ours), and stage 3 (theirs)
- **WHEN** GitLane loads the conflicted file
- **THEN** all three stage texts are available to classify non-conflicting changes, render word-level diffs, and display the Base view

#### Scenario: Add/add conflict or unreadable ancestor loads cleanly without Base
- **GIVEN** an unmerged text file added independently on both branches (no index stage 1) or whose stage 1 blob is binary, oversized, or a symlink while stages 2 and 3 are valid text
- **WHEN** GitLane loads the conflicted file
- **THEN** the file opens in the three-way editor with no Base content and both sides shown for resolution

#### Scenario: Oversized or binary ours/theirs stage blob routes to whole-file picker
- **GIVEN** an unmerged path whose stage 2 or stage 3 blob exceeds 8 MiB, has a symlink/submodule mode, or contains NUL bytes
- **WHEN** GitLane loads the conflicted file
- **THEN** GitLane routes the file to the whole-file side picker without allocating oversized blobs into memory or rendering truncated/lossy text

### Requirement: Non-conflicting hunks can be applied in one click and gate staging safely

When the index stages are available, GitLane MUST distinguish one-sided non-conflicting changes from true conflicts and provide an Apply non-conflicting action that merges all pending non-conflicting hunks into Result without deciding true conflicts. Changes made on disk outside the merge MUST be kept as they are and never counted as pending. Staging from Three-way mode MUST remain disabled while any non-conflicting hunk is pending so unreviewed changes are never silently reverted.

#### Scenario: Apply non-conflicting merges one-sided changes only
- **GIVEN** a conflicted file containing two non-conflicting changes (one left-only, one right-only) and two true conflicts
- **WHEN** the user clicks Apply non-conflicting
- **THEN** both non-conflicting changes are applied into Result, the two true conflicts remain unresolved for manual choice, and the Apply non-conflicting control reflects that no non-conflicting changes remain

#### Scenario: Per-hunk accept and ignore on non-conflicting changes
- **GIVEN** a conflicted file with a pending left-only non-conflicting hunk
- **WHEN** the user clicks accept or ignore in the left gutter for that hunk
- **THEN** Result takes that change, or keeps the common ancestor's lines, while leaving all other hunks unchanged

#### Scenario: Inline mode stages Git's merge
- **GIVEN** a conflicted file with a pending non-conflicting change and every conflict resolved
- **WHEN** the user switches to Inline mode and stages the file
- **THEN** the staged file includes that change as Git merged it

#### Scenario: Pending non-conflicting changes block staging until applied or ignored
- **GIVEN** a conflicted file where all true conflict hunks are resolved but one right-only non-conflicting hunk is still pending
- **WHEN** the user inspects the editor footer
- **THEN** staging remains disabled with a clear prompt to apply or ignore the remaining non-conflicting change, and becomes enabled as soon as that hunk is applied or ignored

#### Scenario: A pending change is read-only in Result
- **GIVEN** a pending right-only non-conflicting hunk
- **WHEN** the user tries to type over its lines in Result
- **THEN** the lines stay as they are and the hunk stays pending until the user applies or ignores it

### Requirement: Per-hunk and whole-side resolution actions update Result immediately

Each conflict hunk MUST offer gutter controls to accept Yours, accept Theirs, ignore a side, keep Both, or undo its decision. Ignoring one side of a conflict MUST resolve it to the other side. The toolbar MUST offer Accept All Left and Accept All Right. Accept All Left/Right MUST resolve undecided conflicts and apply pending same-side non-conflicting hunks without silently discarding opposite-side pending hunks. No resolution MAY be written or staged until the user explicitly stages the file.

#### Scenario: Accepting a side updates Result without staging
- **GIVEN** an unresolved conflict hunk in Three-way mode
- **WHEN** the user clicks the left accept arrow for that hunk
- **THEN** Result replaces the conflict slot with Yours for that hunk, marks the hunk resolved, and leaves the worktree file and Git index unchanged until staged

#### Scenario: Ignoring one side keeps the other
- **GIVEN** an unresolved conflict hunk in Three-way mode
- **WHEN** the user clicks ignore in the Theirs gutter
- **THEN** the hunk is resolved to Yours

#### Scenario: Accept All Left resolves conflicts and left-only changes safely
- **GIVEN** a file with three unresolved conflict hunks and no pending right-only non-conflicting hunks
- **WHEN** the user clicks Accept All Left
- **THEN** every conflict hunk resolves to Yours (and any pending left-only non-conflicting hunk is applied) in Result and the file becomes ready to stage

#### Scenario: Accept All Left preserves pending right-only non-conflicting hunks
- **GIVEN** a file with one unresolved conflict hunk and one pending right-only non-conflicting hunk
- **WHEN** the user clicks Accept All Left
- **THEN** the conflict hunk resolves to Yours while the right-only non-conflicting hunk remains pending for explicit apply or ignore before staging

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

### Requirement: Center Result pane supports direct inline editing with EOL and staleness safety

The user MUST be able to edit the center Result pane directly—both inside conflict regions and on surrounding lines in the same file—while keeping per-hunk Undo available for decided hunks, writing typed lines in the worktree file's line-ending style (LF or CRLF), leaving every other line's ending and the trailing newline as they are, and refusing to stage stale edits if the file changed on disk outside GitLane.

#### Scenario: Manual edit in Result combines both sides
- **GIVEN** a conflict hunk in Three-way mode
- **WHEN** the user edits the hunk text directly inside Result to combine elements from Yours and Theirs
- **THEN** the hunk is marked resolved with the edited text, and staging writes that exact merged content to disk via the Git write path

#### Scenario: Undoing an edit in an open conflict leaves it open
- **GIVEN** an undecided conflict hunk showing the common ancestor's lines
- **WHEN** the user types in it and then types the ancestor's lines back
- **THEN** the hunk is unresolved again

#### Scenario: Editing a context line outside a conflict hunk is preserved on stage
- **GIVEN** a conflicted file where resolving Conflict 1 requires adjusting an import line above the conflict
- **WHEN** the user edits that import line directly in Result and stages the file after resolving all conflicts
- **THEN** the staged file includes both the resolved conflicts and the edited import line

#### Scenario: CRLF worktree file keeps CRLF line endings on stage
- **GIVEN** a conflicted text file whose worktree copy uses CRLF (`\r\n`) while index stage blobs use LF (`\n`)
- **WHEN** the user resolves and stages the file in Three-way mode
- **THEN** non-conflicting changes are still detected and the staged file preserves CRLF line endings

#### Scenario: External edit on disk invalidates stale decisions before staging
- **GIVEN** the user has edited Result (a conflict hunk or context line) in-app and an external tool modifies the conflicted worktree file on disk
- **WHEN** the user attempts to stage the file
- **THEN** GitLane detects the changed file before writing, refuses to overwrite the external edit silently, and refreshes the conflict state

### Requirement: Staging a conflicted file advances to the next unresolved file

When Auto-next file is enabled (the default, remembered across sessions), staging the open file MUST automatically select the next remaining unresolved file in the conflict list. The user MUST still be able to click any already-resolved file in the list to inspect its staged result or unstage it, and MUST be able to collapse the conflicted files sidebar into a compact header file switcher to maximize three-column width.

#### Scenario: Staging advances to the next unresolved file
- **GIVEN** three conflicted files where file 1 is open and files 2 and 3 remain unresolved
- **WHEN** the user clicks Mark resolved & next on file 1
- **THEN** file 1 is staged and selection automatically moves to file 2

#### Scenario: Accepting a side for another file keeps the open one
- **GIVEN** file 1 is open with undecided conflicts
- **WHEN** the user accepts a side for file 2 from its row in the list
- **THEN** file 2 is staged and file 1 stays open

#### Scenario: Collapsing the file sidebar preserves file switching
- **GIVEN** the conflict workspace is open with multiple conflicted files
- **WHEN** the user collapses the conflicted files sidebar
- **THEN** the three-way merge editor expands across the full workspace width and the header displays a compact file switcher showing the active file and remaining unresolved count

### Requirement: Conflict workspace can be minimized to browse the repository and resumed anytime

While a conflict operation is active, the user MUST be able to leave via Browse repo without aborting, losing draft decisions, or cancelling in-flight AI resolve runs. While minimized, GitLane MUST show a persistent banner with Resume resolving (hiding Abort for `unmerged` conflicts and confirming Abort via dialog), expose Resolve actions in Changes, and gate Commit and Discard all until the operation finishes.

#### Scenario: Minimizing conflict workspace allows browsing commit history
- **GIVEN** an active merge with two unresolved files and unsaved hunk picks in file 1
- **WHEN** the user clicks Browse repo
- **THEN** GitLane displays the normal repository workspace with a persistent Merge in progress banner showing the remaining unresolved file count and a Resume resolving button, while normal commit and Discard all actions are gated behind resuming conflict resolution

#### Scenario: Resuming conflict workspace restores draft decisions and AI runs
- **GIVEN** the user minimized the conflict workspace after making unsaved hunk picks in file 1 (or starting an AI resolve run) and inspected a commit on the history graph
- **WHEN** the user clicks Resume resolving in the banner (or Resolve on a conflicted file in Changes)
- **THEN** GitLane returns to the conflict workspace with the unsaved draft choices and AI run state intact

#### Scenario: Minimized banner hides Abort for non-sequencer unmerged conflicts
- **GIVEN** non-sequencer unmerged index conflicts (such as a conflicted stash apply) with the conflict workspace minimized
- **WHEN** the user views the persistent conflict banner
- **THEN** the banner shows the remaining unresolved count and Resume resolving button without displaying an Abort button

#### Scenario: Starting a new conflict operation opens the workspace again
- **GIVEN** the user had minimized an earlier conflict operation that subsequently ended
- **WHEN** a later merge, rebase, cherry-pick, revert, or stash apply encounters conflicts
- **THEN** GitLane opens the conflict workspace automatically rather than keeping it minimized

### Requirement: Browsing the repository cannot silently drop an open operation

While a conflict operation is active, GitLane MUST refuse Unstage all and Stash all, MUST refuse Stage all while conflicts remain, and MUST only unstage a file the operation resolved from the conflict view.

#### Scenario: Whole-tree actions are refused during a merge
- **GIVEN** a minimized merge
- **WHEN** the user runs Unstage all or Stash all
- **THEN** nothing changes and GitLane says the operation must be finished first

#### Scenario: Stage all does not stage conflict markers
- **GIVEN** a minimized merge with a file still in conflict
- **WHEN** the user runs Stage all
- **THEN** nothing is staged and GitLane says the conflicts must be resolved first

#### Scenario: A resolved file stays in the merge
- **GIVEN** a minimized merge with one resolved and staged file
- **WHEN** the user unstages that file from Changes
- **THEN** it stays staged and GitLane points to the conflict view

## MODIFIED Requirements

### Requirement: Proposals wait for review

A landed proposal MUST appear in that file's Result pane only, with the file's pending non-conflicting changes applied. Nothing MUST be written to the worktree or staged until the user stages the file, and the agent MUST NOT be allowed to write files itself.

#### Scenario: Sweep finishes
- **WHEN** a "Resolve all" answer lands for every file
- **THEN** each file shows a proposal in Result awaiting staging or Discard, and the worktree is unchanged
