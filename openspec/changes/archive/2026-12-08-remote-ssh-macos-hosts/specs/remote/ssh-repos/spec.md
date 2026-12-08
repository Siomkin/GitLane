# Spec Delta

## MODIFIED Requirements

### Requirement: Supported server platforms

GitLane SHALL support remote repositories on Linux and macOS servers running x86_64 or arm64/aarch64. On any other server operating system or architecture, opening SHALL fail with an error naming the detected platform, and nothing SHALL be installed.

#### Scenario: Linux arm64 server

- **WHEN** the user opens a repository on an aarch64 Linux server
- **THEN** the matching agent is installed and the repository opens

#### Scenario: macOS server

- **WHEN** the user opens a repository on a macOS server running arm64 or x86_64
- **THEN** the matching agent (`darwin-arm64` or `darwin-x86_64`) is installed and the repository opens

#### Scenario: Unsupported server platform

- **WHEN** the user opens a repository on a server running another OS or architecture (such as FreeBSD or 32-bit ARM)
- **THEN** opening fails with an error naming the platform as unsupported, and nothing is installed
