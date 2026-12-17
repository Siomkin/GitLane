# refs/tag-remote-status Specification

## Purpose

Defines how GitLane inspects tags on a repository's default remote on demand, classifies local tags as synced, local-only, diverged, or unknown, keeps the session cache current across fetches and tag writes, and surfaces tag remote status in the commit graph, tag context menu, and branch navigator.

## ADDED Requirements

### Requirement: Default remote tags are listed on demand without altering local refs

GitLane SHALL list tags on a repository's default remote using a read-only Git network query (`ls-remote --tags`) that does not modify local refs, accepts only non-secret transport auth references, rejects the `.` pseudo-remote and option-like remote names, parses both lightweight and annotated (`^{}` peeled) tag targets strictly from stdout, caps returned entries at a documented bound with a truncation flag, and works identically on local and remote SSH repositories.

#### Scenario: Listing lightweight and annotated tags from the default remote
- **GIVEN** a repository whose default remote `origin` has a lightweight tag `v1.0.0` pointing to commit `A` and an annotated tag `v2.0.0` whose tag object `T` peels to commit `B`
- **WHEN** GitLane queries remote tags for `origin`
- **THEN** the response returns `v1.0.0` with object OID `A` and `v2.0.0` with tag object OID `T` and peeled commit OID `B`
- **AND** no local `refs/tags/*` refs are created, modified, or deleted

#### Scenario: Stderr notices do not corrupt remote tag parsing
- **GIVEN** the remote transport prints an SSH banner or warning to stderr while `ls-remote --tags` succeeds
- **WHEN** GitLane parses the command output
- **THEN** only valid `<hex-oid>\trefs/tags/<name>` and `<hex-oid>\trefs/tags/<name>^{}` lines from stdout are included in the result

#### Scenario: Option-like remote names and the `.` pseudo-remote are rejected
- **GIVEN** a request supplies `--upload-pack=evil` or `.` as the remote name
- **WHEN** GitLane validates the remote tag query
- **THEN** the request fails with a structured error before spawning Git

#### Scenario: Large remote tag lists are bounded and marked truncated
- **GIVEN** a remote hosts more tags than the configured response cap
- **WHEN** GitLane queries remote tags for that remote
- **THEN** the returned tag set is capped at the maximum limit and flagged as truncated

### Requirement: Local tags are classified as synced, local-only, diverged, or unknown

Once a default-remote tag snapshot is loaded, GitLane SHALL classify each local tag by comparing its tag object OID and peeled commit OID against the remote entry: `synced` on match, `diverged` on mismatch, `localOnly` when absent from a complete snapshot, and `unknown` when unqueried, without a remote, or absent from a truncated snapshot.

#### Scenario: Matching lightweight and annotated tags classify as synced
- **GIVEN** a complete remote tag snapshot for `origin` containing lightweight tag `v1.0.0` at commit `A` and annotated tag `v2.0.0` (tag object `T`, peeled commit `B`)
- **WHEN** GitLane classifies local tags `v1.0.0` (commit `A`) and `v2.0.0` (tag object `T`, peeled commit `B`)
- **THEN** both `v1.0.0` and `v2.0.0` classify as `synced`

#### Scenario: Absent local tag classifies as local-only when the snapshot is complete
- **GIVEN** a complete (non-truncated) remote tag snapshot for `origin` that does not contain `v3.0.0`
- **WHEN** GitLane classifies local tag `v3.0.0`
- **THEN** `v3.0.0` classifies as `localOnly`

#### Scenario: Same tag name pointing to a different target classifies as diverged
- **GIVEN** a remote tag snapshot for `origin` where `v1.0.0` points to commit `X` and the local tag `v1.0.0` points to commit `Y`
- **WHEN** GitLane classifies local tag `v1.0.0`
- **THEN** `v1.0.0` classifies as `diverged`

#### Scenario: Unqueried or truncated snapshots never falsely mark tags local-only
- **GIVEN** no remote tag snapshot has been loaded yet, or the loaded snapshot is flagged as truncated and omits `v3.0.0`
- **WHEN** GitLane classifies local tag `v3.0.0`
- **THEN** `v3.0.0` classifies as `unknown` rather than `localOnly`

### Requirement: Remote tag queries run lazily and fail silently without blocking repo open

GitLane SHALL NOT query remote tags during repository open or commit-graph layout. GitLane SHALL refresh the session-scoped default-remote tag snapshot after fetch, lazily on tag context menu open when unqueried, and on manual refresh. Concurrent queries SHALL coalesce, stale repo-switch results SHALL be discarded, and offline or auth errors SHALL fail silently to `unknown` without toasts or prompts.

#### Scenario: Opening a repository makes no remote tag network request
- **GIVEN** a repository with local tags and a configured `origin` remote
- **WHEN** the user opens the repository and views the commit graph
- **THEN** no `ls-remote --tags` network request runs and tag pills render in their unqueried state

#### Scenario: Fetching updates the session remote tag snapshot
- **GIVEN** a repository with a configured default remote `origin` and local tags
- **WHEN** a foreground or background fetch succeeds
- **THEN** GitLane refreshes the default-remote tag snapshot asynchronously without blocking graph refresh

#### Scenario: Opening the tag context menu triggers a lazy query when unqueried
- **GIVEN** no remote tag snapshot has been loaded for the open repository in this session
- **WHEN** the user right-clicks a tag to open its context menu
- **THEN** GitLane initiates a remote tag query for the default remote and updates the menu and tag indicators once the response arrives

#### Scenario: Offline or unauthenticated remote tag query fails silently
- **GIVEN** the network is unreachable or the remote requires credentials not available non-interactively
- **WHEN** a fetch piggyback or tag context menu open triggers a remote tag query
- **THEN** no error toast or interactive password prompt appears and tag status remains `unknown` with a retry option in the tag context menu

### Requirement: Local tag mutations update cached remote status immediately

When a remote tag snapshot is already loaded for the default remote, GitLane SHALL update that snapshot immediately upon local tag creation, pushing a tag to the default remote, or deleting a tag from the default remote, so tag status reflects the user's action without waiting for another network round-trip.

#### Scenario: Pushing a local-only tag flips its status to synced immediately
- **GIVEN** local tag `v1.2.0` is classified as `localOnly` against `origin`
- **WHEN** the user pushes `v1.2.0` to `origin` and the push succeeds
- **THEN** `v1.2.0` immediately updates to `synced` in the graph pill, navigator row, and tag context menu

#### Scenario: Creating a new tag marks it local-only when a complete snapshot exists
- **GIVEN** a complete remote tag snapshot is loaded for `origin` and does not include `v1.3.0`
- **WHEN** the user creates local tag `v1.3.0`
- **THEN** `v1.3.0` immediately classifies as `localOnly`

#### Scenario: Deleting a tag from the default remote removes it from the snapshot
- **GIVEN** `v1.2.0` is recorded as `synced` in the `origin` snapshot
- **WHEN** the user deletes `v1.2.0` locally and on `origin`
- **THEN** `v1.2.0` is removed from the cached `origin` snapshot so recreating `v1.2.0` locally classifies it as `localOnly`

### Requirement: Tag remote status is surfaced in graph pills, tag context menu, and branch navigator

GitLane SHALL display known tag remote status across all three tag surfaces: graph tag pills SHALL distinguish `synced`, `localOnly`, and `diverged` while leaving `unknown` unchanged; the tag context menu SHALL show a status header (with retry on error) and emphasize Push for `localOnly` or `diverged` tags; and the branch navigator SHALL show compact row status badges plus an independent Tags refresh control.

#### Scenario: Graph tag pill reflects synced, local-only, diverged, and unknown states
- **GIVEN** a commit carries tags whose classifications are `synced`, `localOnly`, `diverged`, and (before query) `unknown`
- **WHEN** the commit graph renders those tag pills
- **THEN** the `synced` tag shows a cloud indicator with a tooltip naming the remote, the `localOnly` tag shows a distinct local-only treatment with a local-only tooltip, the `diverged` tag shows a warning indicator with a diverged tooltip, and an `unknown` tag renders without a pushed or local-only badge

#### Scenario: Tag context menu shows status header and emphasizes Push for unpushed tags
- **GIVEN** a repository with default remote `origin` and a `localOnly` tag `v1.4.0`
- **WHEN** the user opens the tag context menu for `v1.4.0`
- **THEN** the top of the menu shows a status header stating the tag is local only (not on `origin`)
- **AND** the Push action is visually emphasized compared to a `synced` tag's menu

#### Scenario: Branch navigator shows tag status indicators and a manual refresh control
- **GIVEN** a repository with local tags and a default remote `origin`
- **WHEN** the user opens the branch navigator on `All` or on the dedicated `Tags` category tab
- **THEN** a refresh control is available for the Tags section independently of section collapse
- **AND** activating it re-queries remote tags for `origin` and updates tag status indicators on matching tag rows
