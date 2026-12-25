## ADDED Requirements

### Requirement: Deterministic rules propose zero-ambiguity conflict resolutions

When the user requests deterministic auto-resolution on a conflicted text file, GitLane SHALL evaluate each conflict region `(base, ours, theirs)` with strict zero-ambiguity rules (`same`, `reformat`, `apart`) and return a labeled proposal only when the result does not depend on choosing between conflicting intents.

#### Scenario: Identical semantic change formatted two ways resolves with rule same
- **GIVEN** a TypeScript conflict where `ours` is `f(a, b)` and `theirs` wraps the same call across multiple lines with a trailing comma
- **WHEN** the user runs "Auto-resolve trivial"
- **THEN** that conflict region is proposed as resolved with rule label `same`

#### Scenario: One side only reformats while the other edits logic resolves with rule reformat
- **GIVEN** a conflict where `base` is `f(a,b)`, `ours` is `f(a, b)`, and `theirs` is `f(a,c)`
- **WHEN** the user runs "Auto-resolve trivial"
- **THEN** that conflict region is proposed with `f(a,c)` and rule label `reformat`

#### Scenario: Indentation-sensitive language treats leading indentation as semantic
- **GIVEN** a Python conflict where `ours` and `theirs` differ in leading line indentation
- **WHEN** the user runs "Auto-resolve trivial"
- **THEN** GitLane MUST NOT classify the indentation difference as layout-only and leaves the region unresolved

#### Scenario: Disjoint token edits on the same line resolve with rule apart
- **GIVEN** a single-line conflict where `base` is `const o = { a: 1, b: 2, c: 3 };`, `ours` changes `a: 1` to `a: 10`, and `theirs` changes `c: 3` to `c: 30`
- **WHEN** the user runs "Auto-resolve trivial"
- **THEN** that conflict region is proposed as `const o = { a: 10, b: 2, c: 30 };` with rule label `apart`

#### Scenario: Semantically diverging conflict is never guessed
- **GIVEN** a conflict where both sides alter the same condition or add/remove lines in different ways
- **WHEN** the user runs "Auto-resolve trivial"
- **THEN** that region remains unresolved and stays active for manual or AI resolution

### Requirement: Deterministic proposals stay in memory and are individually undoable

Auto-resolved hunks SHALL land in the Conflict Workspace draft state without writing to disk or staging until the user marks the file resolved, and each auto-resolved hunk MUST support individual undo as well as undoing all auto-resolved hunks at once.

#### Scenario: Undo one auto-resolved hunk while keeping others
- **GIVEN** a file with three hunks auto-resolved by deterministic rules
- **WHEN** the user clicks Undo on Conflict 2
- **THEN** Conflict 2 returns to its unresolved state while Conflicts 1 and 3 keep their proposals and nothing has been written to the worktree
