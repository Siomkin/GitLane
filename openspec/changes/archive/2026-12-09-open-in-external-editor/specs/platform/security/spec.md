# Spec Delta

## ADDED Requirements

### Requirement: External editor launches enforce worktree containment and never invoke a shell

When GitLane launches an external editor for a repository file, it MUST verify that the target path is a regular file inside the repository worktree without following ancestor or leaf symlinks outside the worktree, and MUST reject paths containing `..` or `.git` components. GitLane MUST pass resolved file and repository paths directly as process arguments without routing through a command shell, so shell metacharacters in repository-controlled filenames cannot execute extra commands.

#### Scenario: Filename containing shell metacharacters
- **WHEN** the user opens a worktree file named `a&b|c$(id).txt` in an external editor
- **THEN** GitLane passes the literal path as a single argument directly to the editor process without shell evaluation

#### Scenario: Symlink leaf pointing outside the repository
- **WHEN** a file path in the worktree is a symlink whose target lies outside the repository and the user attempts to open it in an external editor
- **THEN** GitLane refuses to launch the editor and returns a path-safety error

#### Scenario: Path targeting repository metadata inside .git
- **WHEN** a caller requests opening `.git/config` or `../outside.txt` in an external editor
- **THEN** GitLane refuses to launch the editor and returns an error
