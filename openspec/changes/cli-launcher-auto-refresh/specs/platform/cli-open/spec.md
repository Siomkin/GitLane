# Spec Delta

## ADDED Requirements

### Requirement: An outdated launcher is refreshed at startup

At startup, GitLane SHALL rewrite an installed launcher it owns when that launcher already starts the running copy of GitLane and only its contents are outdated, without asking the user or delaying the window. It MUST NOT install a launcher the user has not installed, repoint one that starts another copy of GitLane, change a file without the ownership marker, or add back a Windows `PATH` entry the user removed. When the rewrite fails, Settings SHALL keep offering Update.

#### Scenario: Starting after an app update that changed the launcher
- **GIVEN** an owned launcher written by an earlier version that starts this copy of GitLane
- **WHEN** the updated GitLane starts
- **THEN** the launcher is rewritten and Settings reports `installed`

#### Scenario: The launcher starts another copy of GitLane
- **GIVEN** an owned launcher that starts a different GitLane executable
- **WHEN** GitLane starts
- **THEN** the launcher is unchanged and Settings reports `needsUpdate`

#### Scenario: The launcher is not installed
- **GIVEN** no `gitlane` launcher is installed
- **WHEN** GitLane starts
- **THEN** no launcher is written

#### Scenario: The user removed the Windows PATH entry
- **GIVEN** an outdated launcher on Windows whose directory the user removed from their user `PATH`
- **WHEN** GitLane starts
- **THEN** the user `PATH` is unchanged and Settings still offers Update

#### Scenario: The launcher cannot be written
- **GIVEN** an outdated launcher in a directory the user cannot write to
- **WHEN** GitLane starts
- **THEN** GitLane opens normally and Settings still offers Update
