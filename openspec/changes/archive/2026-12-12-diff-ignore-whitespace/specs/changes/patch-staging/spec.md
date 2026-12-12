# Spec Delta

## ADDED Requirements

### Requirement: Partial staging and revert are disabled while ignoring whitespace

Whenever an ignore-whitespace mode other than default is active, GitLane MUST disable hunk staging, single-line staging, and Include-view per-difference staging and working-tree revert, and MUST explain that whitespace ignoring must be turned off to apply partial changes. Whole-file stage and unstage actions SHALL remain available.

#### Scenario: Hunk and line staging disabled in single-file working-tree diff
- **GIVEN** the user opens a modified working-tree file in the single-file review
- **WHEN** an ignore-whitespace mode is active
- **THEN** hunk and line stage/unstage controls are disabled with an explanation referencing whitespace ignoring
- **AND** switching back to the default whitespace mode re-enables hunk and line staging

#### Scenario: Include-view difference staging and revert disabled while ignoring whitespace
- **GIVEN** the user opens a modified file in the Include view
- **WHEN** an ignore-whitespace mode is active
- **THEN** per-difference include checkboxes and difference revert controls are disabled
- **AND** a notice explains that whitespace ignoring must be turned off to stage or revert individual differences

#### Scenario: Whole-file staging remains available while ignoring whitespace
- **GIVEN** an ignore-whitespace mode is active
- **WHEN** the user stages or unstages a file using the file-level checkbox or Stage All / Unstage All control
- **THEN** the whole file is staged or unstaged normally
