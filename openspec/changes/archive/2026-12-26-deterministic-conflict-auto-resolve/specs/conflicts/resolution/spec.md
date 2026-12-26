## ADDED Requirements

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
