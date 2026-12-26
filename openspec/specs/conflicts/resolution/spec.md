# conflicts/resolution Specification

## Purpose

AI-assisted resolution of merge and rebase conflicts: how a resolve request reaches the agent, and how its answer becomes per-file proposals the user reviews before anything is written.

## Requirements

### Requirement: One resolve request is one agent session

GitLane MUST send each AI resolve request to the agent as a single session with a single prompt, whether it targets one file or every unresolved text conflict. A "Resolve all" request MUST NOT start one agent session per file.

#### Scenario: Resolve all with three conflicted files
- **GIVEN** three unresolved text conflicts
- **WHEN** the user picks "Resolve all" with an agent
- **THEN** exactly one agent session is started, and its prompt contains all three files

#### Scenario: Resolve one file
- **WHEN** the user picks "Resolve with AI" on one conflicted file
- **THEN** exactly one agent session is started, and its prompt contains only that file

### Requirement: The agent sees every targeted file with its note

The prompt MUST include each targeted file's path, its full worktree content with conflict markers, and the user's note for that file when one was entered. Binary conflicts MUST NOT be included.

#### Scenario: Note attached to its file
- **GIVEN** the user wrote "keep our logging" on `a.ts` and nothing on `b.ts`
- **WHEN** "Resolve all" starts
- **THEN** the prompt shows that note with `a.ts`, and no note with `b.ts`

#### Scenario: Binary conflict skipped
- **GIVEN** one text conflict and one binary conflict
- **WHEN** "Resolve all" starts
- **THEN** only the text file is sent to the agent

### Requirement: The agent answers per conflict

The prompt MUST label each conflict of each file with its number, and MUST ask the agent for only the replacement of each numbered conflict, not the whole file. GitLane MUST rebuild each file from those replacements, keeping every line outside the conflicts and the file's line endings. A file with a numbered conflict left unanswered, or whose markers cannot be numbered unambiguously, MUST show its own error. An answer that gives a whole file instead MUST still be accepted.

#### Scenario: Large file, one-line conflict
- **GIVEN** a 2,000-line file with one conflict
- **WHEN** the agent answers with that conflict's replacement
- **THEN** the proposal is the whole file with only that conflict replaced

#### Scenario: Conflict left unanswered
- **GIVEN** a file with two conflicts
- **WHEN** the agent answers only conflict 1
- **THEN** the file shows an error and no proposal

### Requirement: Each file is judged on its own

GitLane MUST match the agent's answer to files by path and judge each file separately. A file with no answer, an empty answer, leftover conflict markers, or a file that changed on disk while the agent ran MUST show its own error. Every other file in the same request MUST still land its proposal.

#### Scenario: One file missing from the answer
- **GIVEN** a request for `a.ts` and `b.ts`
- **WHEN** the agent returns a resolved body for `a.ts` only
- **THEN** `a.ts` shows a proposal in its Output pane, and `b.ts` shows that the agent didn't return it

#### Scenario: One file left with markers
- **WHEN** the agent's body for `b.ts` still contains `<<<<<<<` / `>>>>>>>` lines
- **THEN** `b.ts` shows an error and no proposal, and `a.ts` lands its proposal

#### Scenario: File changed during the run
- **GIVEN** `a.ts` was edited on disk after the request started
- **WHEN** the answer arrives
- **THEN** `a.ts` is refused with a "changed on disk" error, and the other files land

#### Scenario: File content with its own code fences
- **GIVEN** a conflicted Markdown file that contains fenced code blocks
- **WHEN** the agent returns its resolved body
- **THEN** the proposal keeps those fenced blocks intact

### Requirement: Proposals wait for review

A landed proposal MUST appear in that file's Result pane only, with the file's pending non-conflicting changes applied. Nothing MUST be written to the worktree or staged until the user stages the file, and the agent MUST NOT be allowed to write files itself.

#### Scenario: Sweep finishes
- **WHEN** a "Resolve all" answer lands for every file
- **THEN** each file shows a proposal in Result awaiting staging or Discard, and the worktree is unchanged

### Requirement: Stop ends the whole request

While a request is in flight, every targeted file MUST show it is resolving. Stop on any file of the request MUST end the agent session and discard every file's result in that request, because they share one session. A file resolved or discarded by hand MUST drop only that file, and the session MUST end once no file in the request is still waiting. Switching repository MUST end the session.

#### Scenario: Stop one of three
- **GIVEN** a "Resolve all" request in flight for `a.ts`, `b.ts`, `c.ts`
- **WHEN** the user presses Stop on `b.ts`
- **THEN** the agent session ends, and none of the three files lands a proposal

#### Scenario: A file resolved by hand mid-request
- **GIVEN** a "Resolve all" request in flight for `a.ts` and `b.ts`
- **WHEN** the user resolves `b.ts` by hand
- **THEN** the session keeps running, and only `a.ts` lands when it answers

### Requirement: An oversized request is refused before it starts

When the targeted files' conflicted content is larger than GitLane's size budget for one request, GitLane MUST refuse to start it and tell the user to resolve files individually. It MUST NOT split the request into several sessions.

#### Scenario: Large merge
- **GIVEN** unresolved text conflicts whose combined content exceeds the budget
- **WHEN** the user picks "Resolve all"
- **THEN** no agent session starts, and the user is told the set is too large for one pass

### Requirement: Aborting a carry never destroys work outside the recovery stashes

When HEAD differs from where a worktree-handoff carry was applied, aborting it MUST end the carry without changing any file and MUST keep the recovery stashes. Otherwise aborting MUST save the tracked and staged worktree content to a named stash before discarding it, including when conflicts are unresolved.

#### Scenario: HEAD moved since the carry

- **WHEN** a carry marker is still active, the user has since moved HEAD, and the user aborts the carry
- **THEN** the carry ends, no file changes, and the recovery stashes remain

#### Scenario: Edits made after the carry

- **WHEN** the user edited tracked files after the carry and then aborts it
- **THEN** the worktree returns to HEAD and those edits are available in a stash named as a carry abort backup

#### Scenario: A file staged after the carry

- **WHEN** the user staged a new file after the carry and then aborts it
- **THEN** that file is available in the backup stash

#### Scenario: Unresolved conflicts at abort

- **WHEN** the carry still has unmerged files and the user aborts it
- **THEN** the abort succeeds and the backup stash holds the conflicted content

#### Scenario: Nothing to back up

- **WHEN** tracked files already match HEAD and the user aborts the carry
- **THEN** no backup stash is created

#### Scenario: The confirmation is accurate

- **WHEN** the abort confirmation is shown
- **THEN** it states that tracked changes are saved to a backup stash before being discarded

### Requirement: Non-sequencer index conflicts open the conflict workspace

When the repository index contains unmerged entries and no git sequencer operation, worktree-handoff carry, or read-only advisory (`git am` or `git bisect`) is active, GitLane MUST open the conflict workspace with every unmerged path listed for resolution.

#### Scenario: Stash apply leaves text and modify/delete conflicts
- **GIVEN** a clean repository with a stash whose changes conflict with HEAD on a modified file and a deleted file
- **WHEN** the user applies the stash (with or without `--index`) or pops the stash
- **THEN** GitLane opens the conflict workspace listing both conflicted paths without displaying a raw git failure toast, and the user can resolve the text conflict in the hunk editor or with AI and resolve the modify/delete conflict via the side picker

#### Scenario: Terminal command leaves unmerged index entries
- **GIVEN** a repository with no active sequencer state or read-only advisory
- **WHEN** an external command such as `git stash apply`, `git apply -3`, or `git checkout -m` leaves unmerged entries in the index
- **THEN** GitLane detects the unmerged paths on refresh and opens the conflict workspace

#### Scenario: Read-only advisory stays read-only
- **GIVEN** a `git am` operation is in progress and has left unmerged index entries
- **WHEN** GitLane reads the repository operation status
- **THEN** GitLane keeps the read-only advisory banner and does not take over the center pane with the conflict workspace

### Requirement: Non-sequencer conflicts exit automatically when the last file is staged

For non-sequencer unmerged conflicts, the conflict workspace banner MUST NOT display sequencer actions (Abort, Skip, or Continue). Resolving and staging the final unmerged path MUST return the repository to the normal working tree view with the resolved files staged.

#### Scenario: Banner hides sequencer buttons for unmerged conflicts
- **GIVEN** the conflict workspace is open for non-sequencer unmerged index conflicts
- **WHEN** the user views the conflict banner
- **THEN** the banner shows the remaining unresolved conflict count and does not show Abort, Skip, or Continue buttons

#### Scenario: Staging the last conflicted file exits the conflict workspace
- **GIVEN** two unmerged files from a stash apply are open in the conflict workspace
- **WHEN** the user resolves and stages both files
- **THEN** the conflict workspace closes automatically and the normal workspace shows the resolved files as staged

#### Scenario: Conflicted stash pop preserves the stash
- **GIVEN** the user runs Pop on a stash that conflicts with HEAD
- **WHEN** the user resolves and stages every conflicted file in the conflict workspace
- **THEN** the original stash remains on the stash stack until the user drops it explicitly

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

### Requirement: Layout-only conflicts can be resolved without AI

For an open TypeScript, JavaScript, Rust, or JSON text conflict in the three-way view, GitLane MUST offer an Auto-resolve action showing how many undecided conflicts qualify, and MUST hide it when none do. A conflict qualifies when Yours and Theirs differ only in layout (rule `same`, which takes Yours), or when one side differs from the common ancestor only in layout (rule `reformat`, which takes the other side). GitLane MUST take one side whole and MUST NOT combine text from both.

#### Scenario: Both sides made the same edit with different indentation
- **GIVEN** a TypeScript conflict where Yours and Theirs contain the same lines indented by different amounts
- **WHEN** the user runs Auto-resolve
- **THEN** the conflict resolves to Yours with the rule `same`

#### Scenario: One side only reformatted
- **GIVEN** a `.ts` conflict where the ancestor is `f(a,b)`, Yours is `f(a, b)`, and Theirs is `f(a,c)`
- **WHEN** the user runs Auto-resolve
- **THEN** the conflict resolves to `f(a,c)` with the rule `reformat`

#### Scenario: Separate edits on one line are not combined
- **GIVEN** a conflict where the ancestor is `slice(0, n)`, Yours is `slice(1, n)`, and Theirs is `slice(0, n - 1)`
- **WHEN** the file is open
- **THEN** the conflict does not qualify and stays unresolved

#### Scenario: No common ancestor
- **GIVEN** a file added on both branches with a conflict whose sides differ in more than layout
- **WHEN** the file is open
- **THEN** the conflict does not qualify

#### Scenario: Git trimmed shared lines from the conflict
- **GIVEN** a conflict where Yours only re-indented, and Theirs added a line that git moved out of the conflict because Yours has a matching one
- **WHEN** the user runs Auto-resolve
- **THEN** the result keeps every line Theirs added

#### Scenario: Git merged one side's change into the same lines
- **GIVEN** a conflict with no unchanged line between it and a change git merged by itself
- **WHEN** GitLane evaluates it
- **THEN** the `reformat` rule does not apply

#### Scenario: Nested conflict markers
- **GIVEN** a criss-cross merge whose ancestor section contains conflict markers
- **WHEN** the file is open
- **THEN** Auto-resolve is not offered for that file

#### Scenario: Unsupported file type
- **GIVEN** a conflicted Python, YAML, Markdown, or Makefile file whose sides differ only in indentation
- **WHEN** the file is open
- **THEN** Auto-resolve is not offered

### Requirement: Meaningful differences are never treated as layout

Layout MUST mean only indentation, trailing whitespace, line endings, and, in file types that cannot contain JSX, spacing next to brackets, commas, and semicolons. Line breaks, blank lines, trailing commas, comment text, indentation inside a block comment, and string contents MUST count as meaningful. When GitLane cannot tell whether whitespace lies inside a string or template that spans lines, it MUST NOT auto-resolve any conflict in that file.

#### Scenario: A line break changes the result
- **GIVEN** a JavaScript conflict where Yours is `return value` and Theirs puts `value` on the line after `return`
- **WHEN** the file is open
- **THEN** the conflict does not qualify

#### Scenario: A trailing comma changes the type
- **GIVEN** a Rust conflict where Yours is `(a,)` and Theirs is `(a)`
- **WHEN** the file is open
- **THEN** the conflict does not qualify

#### Scenario: Whitespace inside a string
- **GIVEN** a conflict where the sides differ only in the spaces inside a quoted string
- **WHEN** the file is open
- **THEN** the conflict does not qualify

#### Scenario: Conflict inside a multi-line template
- **GIVEN** a TypeScript file where a template literal opened above the conflict closes below it, and the sides differ only in indentation
- **WHEN** the file is open
- **THEN** Auto-resolve is not offered for that file

#### Scenario: Spacing in JSX text
- **GIVEN** a `.tsx` conflict where Yours is `{first}, {last}` and Theirs is `{first},{last}`
- **WHEN** the file is open
- **THEN** the conflict does not qualify

### Requirement: Auto-resolved conflicts are labeled, undoable drafts

Auto-resolve MUST change only undecided conflicts in the open file and MUST NOT write to the worktree or index. Each auto-resolved conflict MUST show which side was taken and why, and MUST be undoable alone or together with every other auto-resolved conflict in the file. Undoing them together MUST keep the user's own decisions.

#### Scenario: Existing decisions are kept
- **GIVEN** the user resolved Conflict 1 by hand and Conflict 2 qualifies
- **WHEN** the user runs Auto-resolve
- **THEN** Conflict 1 keeps the user's decision and Conflict 2 is resolved

#### Scenario: Undo one
- **GIVEN** three auto-resolved conflicts
- **WHEN** the user presses Undo on Conflict 2
- **THEN** Conflict 2 is unresolved, Conflicts 1 and 3 stay resolved, and the worktree is unchanged

#### Scenario: Undo all keeps manual changes
- **GIVEN** two auto-resolved conflicts, one of which the user then edited in Result
- **WHEN** the user undoes all auto-resolved conflicts
- **THEN** the edited conflict keeps the user's text and the other is unresolved

#### Scenario: Agent rewrite is not discarded
- **GIVEN** an agent's whole-file rewrite is waiting for review
- **WHEN** the file is open
- **THEN** Auto-resolve is not offered

#### Scenario: File changes on disk
- **GIVEN** an auto-resolved conflict
- **WHEN** another tool changes that conflict's lines on disk
- **THEN** the auto-resolved decision is dropped and the conflict is unresolved

#### Scenario: Only the ancestor changes
- **GIVEN** a conflict auto-resolved by the `reformat` rule
- **WHEN** the merge is redone outside GitLane with the same two sides but a different ancestor, and the rule no longer applies
- **THEN** the auto-resolved decision is dropped and cannot be staged
