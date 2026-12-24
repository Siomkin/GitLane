# Spec Delta

## ADDED Requirements

### Requirement: A damaged saved-connections file is never overwritten

Saving or deleting a saved SSH connection SHALL be refused when the existing saved-connections file cannot be read or parsed. The file MUST be left unchanged, and the error SHALL name it and ask the user to fix or remove it. A file that does not exist SHALL be treated as an empty list.

#### Scenario: Saving over a damaged file

- **WHEN** the saved-connections file contains invalid JSON and the user saves a new connection
- **THEN** saving fails with an error that names the file
- **AND** the file's contents are unchanged

#### Scenario: Deleting with a damaged file

- **WHEN** the saved-connections file cannot be parsed and a delete is requested
- **THEN** the delete fails and the file's contents are unchanged

#### Scenario: First connection

- **WHEN** no saved-connections file exists and the user saves a connection
- **THEN** the file is created with that connection

#### Scenario: Listing with a damaged file

- **WHEN** the saved-connections file cannot be parsed and the connections are listed
- **THEN** the list is empty and the file's contents are unchanged
