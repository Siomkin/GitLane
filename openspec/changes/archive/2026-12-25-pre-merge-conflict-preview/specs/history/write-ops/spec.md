## ADDED Requirements

### Requirement: Merge preview inspects conflicts without modifying repository state

When previewing a merge between two commit-ish refs, GitLane SHALL compute whether the merge is clean or conflicting without modifying the working tree, the index, or `HEAD`.

#### Scenario: Clean merge preview in drag-and-drop menu
- **GIVEN** two diverged branches with non-overlapping changes
- **WHEN** the user drops the source branch onto the target branch and opens the drag-and-drop action menu
- **THEN** the merge action displays a clean-merge indicator (`0 conflicts`)
- **AND** `git status` and `HEAD` remain unchanged

#### Scenario: Conflicting merge preview lists files and region counts
- **GIVEN** two branches that modify overlapping hunks in `src/a.ts` (two hunks) and `src/b.ts` (one hunk)
- **WHEN** the user opens the drag-and-drop merge menu for those branches
- **THEN** the merge action displays `2 files · 3 conflicts`
- **AND** expanding the preview lists `src/a.ts` (`2 regions`) and `src/b.ts` (`1 region`) without starting a merge

#### Scenario: Binary or modify-delete conflict reports zero text regions
- **GIVEN** a merge where a binary file or delete/modify path conflicts
- **WHEN** the merge preview runs
- **THEN** the conflicting path is listed with `0` text conflict regions and labeled as a non-text conflict

#### Scenario: Older Git version degrades gracefully
- **GIVEN** a host with Git older than 2.38 where `git merge-tree --write-tree` is unsupported
- **WHEN** the merge preview runs
- **THEN** GitLane returns an unavailable preview state and keeps the merge action usable without showing an error dialog

#### Scenario: Very large conflict lists are capped
- **GIVEN** a merge that would conflict in more than 200 files
- **WHEN** the merge preview runs
- **THEN** the first 200 paths are listed and the indicator shows the count as a floor (`200+ files`)

#### Scenario: Preview cannot match the real merge
- **GIVEN** a repository with a custom merge driver, a merge strategy configured for the target branch, or a partial clone missing the needed blobs
- **WHEN** the merge preview runs
- **THEN** GitLane returns an unavailable preview state without running the driver or contacting a remote
- **AND** the merge action stays usable
