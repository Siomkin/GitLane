## Purpose

Captures the security invariants GitLane relies on at the platform level: which URLs it will open, how updates are verified, how macOS builds are signed, which remote content the PR view may load, and how user-supplied paths reach operating-system openers.

## Requirements

### Requirement: External links open only with http, https, or mailto

GitLane MUST refuse to hand any URL whose scheme is not `http`, `https`, or `mailto` to the operating system, regardless of where the URL came from (forge metadata, PR markdown, commit messages). A refused link MUST be inert rather than opened inside the app window.

#### Scenario: javascript link in a PR body
- **WHEN** a pull-request description contains a link whose href begins with `javascript:`
- **THEN** activating it neither opens a browser nor executes anything, and the app window does not navigate

### Requirement: Every update is signature-verified on every channel

An update MUST be installed only if its artifact signature verifies against the public key built into the app. This MUST hold for the stable and the beta channel alike, and switching channel MUST NOT disable verification.

#### Scenario: beta channel manifest with an unsigned artifact
- **WHEN** the beta manifest points at an artifact whose signature does not verify
- **THEN** the update is refused with a visible error and the installed version is unchanged

### Requirement: macOS release builds are signed with a Developer ID and notarised

Release artifacts for macOS MUST be signed with a Developer ID certificate and notarised, so a first launch on a default-configured Mac does not require the user to override Gatekeeper. A release build MUST fail rather than publish an ad-hoc-signed artifact when the signing material is configured; when it is not configured, the build MUST label the artifact as unsigned in the release notes.

Whether signing material is configured MUST be decided at run time inside the release run from the presence of the configured secrets, and MUST NOT depend on the workflow definition being evaluated against secret values. The release workflow MUST start its jobs on every release tag push whether or not signing secrets are configured, and a push that is not a release tag MUST NOT produce a Release workflow run at all.

#### Scenario: fresh install on a default Mac
- **WHEN** a user downloads the stable DMG and opens the app for the first time
- **THEN** macOS launches it without a "cannot be opened because the developer cannot be verified" dialog

#### Scenario: signing secrets absent on a release run
- **WHEN** the release workflow runs without Apple signing secrets
- **THEN** the run still produces artifacts, and the release notes state that the macOS build is unsigned

#### Scenario: release tag pushed with partially configured secrets
- **WHEN** a `v*` tag is pushed while `APPLE_CERTIFICATE` is set but another required signing secret is empty
- **THEN** the run starts, the macOS leg fails with a message naming the missing secret, and no ad-hoc-signed macOS artifact is published

#### Scenario: ordinary branch push
- **WHEN** a commit is pushed to any branch without a release tag
- **THEN** no Release workflow run is created, failed or otherwise

### Requirement: PR markdown image policy and content-security policy agree

The set of image sources the pull-request markdown renderer accepts MUST be the same set the content-security policy allows. An image from any other host MUST be replaced by its alt text, never left as a broken image.

#### Scenario: badge from an allowed host
- **WHEN** a PR body embeds an image from a host on the allow-list
- **THEN** the image renders

#### Scenario: image from a host outside the allow-list
- **WHEN** a PR body embeds an image from a host not on the allow-list
- **THEN** the alt text is shown in its place and no request is made to that host

### Requirement: User paths reach OS openers as paths, never as options

When GitLane asks the operating system to reveal or open a repository path, the path MUST be passed so that it cannot be interpreted as an option, even when it begins with `-`.

#### Scenario: repository directory named with a leading dash
- **WHEN** the user reveals a worktree whose directory name begins with `-`
- **THEN** the file manager opens that directory, and no opener reports an unknown option

### Requirement: Worktree file reads refuse repository metadata inside .git

Every operation that returns worktree file content over IPC, locally or over the remote SSH agent, MUST refuse any repo-relative path containing a `.git` component, matched case-insensitively and including the names NTFS resolves to `.git` (trailing dots or spaces, an alternate-data-stream suffix, the `git~1` short name), so repository configuration, hooks, and internal state cannot be read through worktree file APIs. Operations that never return file content are outside this requirement.

#### Scenario: Text read targeting .git/config
- **WHEN** a caller requests worktree text for `.git/config` or `.GIT/config`
- **THEN** GitLane refuses the read with an error and returns no file content

#### Scenario: Binary blob read targeting .git metadata
- **WHEN** a caller requests a working-tree binary blob for `.git/index` or `nested/.gIt/hooks/pre-commit`
- **THEN** GitLane refuses the read with an error and returns no bytes

#### Scenario: Windows alias of .git
- **WHEN** a caller requests worktree text for `GIT~1/config` or `.git./config`
- **THEN** GitLane refuses the read with an error and returns no file content

#### Scenario: Ordinary file whose name only resembles .git
- **WHEN** a caller requests worktree text for `.gitignore` or `docs/.github/notes.md`
- **THEN** GitLane returns the file content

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
