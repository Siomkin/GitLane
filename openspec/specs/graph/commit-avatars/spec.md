# graph/commit-avatars Specification

## Purpose

Defines local deterministic commit-author avatars in GitLane: procedural style selection, offline zero-network generation, global and per-identity seed customization, bounded canvas caching, and consistent rendering across all commit-author surfaces.

## Requirements

### Requirement: Default human commit avatar style stays Initials

When no explicit avatar style preference is stored, GitLane SHALL render human commit-author avatars as initials on the author's deterministic identity colour. A corrupt or unrecognized stored avatar style value SHALL degrade safely to Initials without failing launch.

#### Scenario: Fresh installation defaults to Initials
- **GIVEN** no avatar style preference is stored
- **WHEN** GitLane opens a repository with commits by human authors
- **THEN** human commit nodes and author surfaces render initials on each author's identity colour

#### Scenario: Corrupt stored avatar style degrades safely
- **GIVEN** persisted UI preferences contain an unrecognized avatar style value such as `"unknown-style"` or a non-string
- **WHEN** GitLane starts
- **THEN** GitLane launches cleanly and treats the avatar style as Initials

### Requirement: Users can select a local procedural avatar style in Settings

Settings → General → Commit nodes SHALL expose an avatar style selector offering Initials plus the curated procedural styles: Thumbs, Pixel Art, Identicon, Shapes, Rings, Glass, and Lorelei. Selecting a style SHALL apply immediately without restarting and persist across restarts and repository switches. When Commit icons are turned off, the avatar style and global seed controls SHALL be disabled and classic graph dots SHALL render unchanged.

#### Scenario: Selecting a procedural style applies immediately and persists
- **GIVEN** Settings → General → Commit nodes is open with Commit icons enabled and style set to Initials
- **WHEN** the user selects Thumbs and restarts GitLane
- **THEN** commit author avatars update to Thumbs immediately and remain Thumbs after restart and across repository switches

#### Scenario: Turning Commit icons off disables procedural avatar controls
- **GIVEN** Settings → General → Commit nodes has Commit icons enabled and style set to Shapes
- **WHEN** the user switches Commit icons off
- **THEN** the avatar style and global seed controls become disabled and the commit graph paints classic coloured dots

### Requirement: Procedural avatars generate locally with zero network requests and no disk cache

Every procedural avatar MUST be generated deterministically on the local device without making any network requests, transmitting author emails externally, or writing image files to disk. The same normalized author email (trimmed and lower-cased, falling back to author name when email is empty), style, and effective seed MUST always produce the identical avatar across repositories and restarts.

#### Scenario: Offline deterministic generation across repositories
- **GIVEN** the device has no network connectivity and the avatar style is set to Identicon
- **WHEN** the user views commits by `alice@example.com` in two different repositories and across an app restart
- **THEN** both repositories render the exact same avatar for `alice@example.com` with zero outbound network requests and no avatar files written to disk

#### Scenario: Email normalization keeps one avatar per person
- **GIVEN** the avatar style is set to Pixel Art
- **WHEN** two commits have author emails `Alice@Example.com` and ` alice@example.com `
- **THEN** both commits render the exact same procedural avatar

#### Scenario: Missing email falls back to author name
- **GIVEN** the avatar style is set to Rings and a commit has an empty author email with author name `Alice`
- **WHEN** the commit renders
- **THEN** the procedural avatar derives deterministically from the normalized author name

### Requirement: Global avatar seed shifts procedural avatars deterministically

Settings → General → Commit nodes SHALL provide a global avatar seed input with a randomize action. When a non-empty global seed is set, it SHALL combine deterministically with each author's normalized identity key to alter generated avatars across all authors without a per-identity override; when empty, avatars SHALL derive from the author identity key alone. The global seed SHALL persist across restarts and SHALL be disabled when Commit icons are off or style is Initials.

#### Scenario: Entering a global seed alters procedural avatars deterministically
- **GIVEN** the avatar style is set to Thumbs and the global seed is empty
- **WHEN** the user enters a non-empty global seed in Settings → General → Commit nodes
- **THEN** procedural avatars update immediately to a deterministic set derived from each author's identity combined with that global seed, and the seed persists across restarts

#### Scenario: Randomizing the global seed produces a new seed value
- **GIVEN** the avatar style is set to Glass in Settings → General → Commit nodes
- **WHEN** the user activates the randomize control next to the global seed input
- **THEN** a new non-empty seed populates the input, persists, and refreshes procedural avatars immediately

#### Scenario: Clearing the global seed restores email-only avatars
- **GIVEN** a non-empty global seed is active under style Shapes
- **WHEN** the user clears the global seed input
- **THEN** procedural avatars revert to the exact avatars produced with no global seed

#### Scenario: Global seed control is disabled when style is Initials
- **GIVEN** Settings → General → Commit nodes has Commit icons enabled and style set to Initials
- **WHEN** the user views the Commit nodes card
- **THEN** the global seed input and randomize action are disabled

### Requirement: Per-identity seed overrides customize one identity without shifting others

Settings → Identities SHALL let users view, edit, randomize, and reset an avatar seed override for any saved identity or global git identity that has an email address. A non-empty per-identity seed SHALL take precedence over the global seed for commits matching that normalized email across all surfaces while leaving other authors' avatars unchanged, and SHALL persist across restarts.

#### Scenario: Setting a per-identity seed changes only that identity
- **GIVEN** the avatar style is set to Lorelei and commits exist from `alice@example.com` and `bob@example.com`
- **WHEN** the user sets a custom avatar seed for `alice@example.com` in Settings → Identities
- **THEN** `alice@example.com`'s avatar updates immediately across the app while `bob@example.com`'s avatar stays unchanged

#### Scenario: Per-identity seed takes precedence over the global seed
- **GIVEN** a global seed `"team-a"` is active and `alice@example.com` has a per-identity seed `"my-look"`
- **WHEN** commits by `alice@example.com` and `bob@example.com` render
- **THEN** `alice@example.com`'s avatar derives from her email plus `"my-look"` while `bob@example.com`'s avatar derives from his email plus `"team-a"`

#### Scenario: Resetting a per-identity seed restores the inherited avatar
- **GIVEN** `alice@example.com` has a saved per-identity seed override
- **WHEN** the user resets `alice@example.com`'s avatar seed in Settings → Identities
- **THEN** the per-identity override is removed and `alice@example.com`'s avatar reverts to the global seed (or email-only when global seed is empty)

### Requirement: Procedural avatars render consistently across commit-author surfaces

When a procedural style is active, GitLane SHALL display the generated avatar consistently on graph commit nodes (preserving the ringed dot layout), single human co-author badges, node hover cards, commit inspector author blocks, commit trailer People rows, multi-commit selection lists, file history/blame summary cards, and Settings → Identities previews.

#### Scenario: Same human author matches across all surfaces
- **GIVEN** Commit icons are enabled and style is set to Thumbs
- **WHEN** the user views a commit authored by `alice@example.com` in the graph, hovers its node, inspects it in the commit inspector, views it in file history, and views `alice@example.com` in Settings → Identities
- **THEN** every surface displays the identical generated avatar for `alice@example.com`

#### Scenario: Single human co-author badge uses the procedural avatar
- **GIVEN** Commit icons are enabled and style is set to Identicon
- **WHEN** a commit has a single human `Co-authored-by` trailer
- **THEN** the companion badge displays that co-author's procedural avatar

### Requirement: Known agents, unknown bots, multi co-author badges, and merge commits preserve precedence

Activating a procedural avatar style SHALL NOT replace bundled marks for known AI co-worker agents, classic fallback dots for unknown automation authors, `+N` overflow badges for multiple co-authors, or hollow junction rings for merge commits.

#### Scenario: Known AI agents, unknown bots, and merge commits preserve existing precedence
- **GIVEN** Commit icons are enabled and style is set to Lorelei
- **WHEN** the graph renders a commit authored by Claude, a commit authored by `release[bot]`, and a merge commit authored by `alice@example.com`
- **THEN** the Claude commit renders its bundled Claude mark, `release[bot]` renders the classic fallback dot, and the merge commit renders a hollow junction ring

#### Scenario: Multiple co-authors keep the +N badge
- **GIVEN** Commit icons are enabled and style is set to Identicon
- **WHEN** a commit has three `Co-authored-by` trailers
- **THEN** the companion badge displays `+3`

### Requirement: Canvas avatar decoding degrades gracefully and bounds retained memory

While a procedural style definition or avatar image is still loading or decoding, or if image decoding fails, GitLane SHALL paint the human author's initials on their identity colour and repaint automatically once ready. Decoded avatar bitmaps retained for canvas painting SHALL remain bounded by a fixed maximum capacity regardless of repository history size.

#### Scenario: Transient fallback to initials before repaint on decode
- **GIVEN** the user switches the avatar style to Lorelei on an open repository
- **WHEN** the graph paints before the style definition and avatar image finish loading and decoding
- **THEN** human commit nodes paint initials on their identity colour without blank circles, and automatically repaint with the procedural avatars once ready

#### Scenario: Large repository history keeps decoded bitmap cache bounded
- **GIVEN** a repository history containing more distinct human authors than the canvas avatar cache capacity
- **WHEN** the user scrolls through the full commit graph
- **THEN** retained decoded avatar entries never exceed the configured cache bound, evicting least-recently-used entries while re-decoding smoothly if scrolled back
