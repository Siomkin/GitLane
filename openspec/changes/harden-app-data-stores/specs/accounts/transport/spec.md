# Spec Delta

## ADDED Requirements

### Requirement: A damaged OAuth client-ID file is never overwritten

Saving or clearing a per-host OAuth client ID SHALL be refused when the existing client-ID file cannot be read or parsed. The file MUST be left unchanged, and the error SHALL name it and ask the user to fix or remove it. A file that does not exist SHALL be treated as having no client IDs.

#### Scenario: Saving over a damaged file

- **WHEN** the client-ID file contains invalid JSON and the user saves a client ID for `gitlab.example.com`
- **THEN** saving fails with an error that names the file
- **AND** the file's contents are unchanged

#### Scenario: Signing in with a damaged file

- **WHEN** the client-ID file cannot be parsed and the user signs in to a host that has a built-in client ID
- **THEN** the sign-in uses the built-in client ID
