# changes/commit Delta

## ADDED Requirements

### Requirement: Whole hunks can be staged in the Include view

When the Include view shows hunk headers and the file can be staged one difference at a time, each
header SHALL offer "Stage hunk", which stages every difference of the hunk that is not fully staged.
When all of them are staged, it SHALL offer "Unstage hunk" instead. No other hunk SHALL change.

#### Scenario: Stage the rest of a partly staged hunk
- **WHEN** a hunk holds one staged and one unstaged difference and the user presses "Stage hunk"
- **THEN** both differences are staged and the button reads "Unstage hunk"

#### Scenario: Whole-file mode
- **WHEN** the diff shows the whole file without hunk headers
- **THEN** only the controls beside each difference are offered

### Requirement: Whole hunks can be discarded in the Include view

Beside "Stage hunk", the header SHALL offer "Discard hunk", which asks for confirmation and then
restores every difference of the hunk to its index content. It SHALL be disabled, saying why, when part
of the hunk is staged, and SHALL NOT be shown when all of it is. The index and other hunks SHALL stay
unchanged.

#### Scenario: Discard a hunk with two differences
- **WHEN** a hunk holds two unstaged differences and the user presses "Discard hunk" and confirms
- **THEN** both go back to their index content, and other hunks and the index are unchanged

#### Scenario: Part of the hunk is staged
- **WHEN** a hunk holds a staged difference and an unstaged one
- **THEN** "Discard hunk" is disabled and says to unstage the staged part first
