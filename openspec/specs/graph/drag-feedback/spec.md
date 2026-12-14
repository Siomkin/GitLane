# graph/drag-feedback Specification

## Purpose

Defines the live visual feedback shown while dragging a branch ref across commit rows and branch/remote targets so users always see what they are dragging and which exact target will receive the drop.

## Requirements

### Requirement: Hovered valid drop target highlights distinctly during drag

While a pointer-driven branch drag is active, GitLane MUST highlight only the single valid drop target currently under the pointer with smooth transitions and clear it when the pointer leaves. Hovered bare commit rows MUST show a neutral wash and a smooth-fading dotted accent inset border distinct from selected rows with no text shift. Hovered valid ref targets MUST show a crisp active accent border and tint (with a high-contrast surface-cutout ring on solid-accent current branch pills), while non-hovered and invalid targets MUST stay quiet.

#### Scenario: Dragging a local branch across bare commit rows
- **GIVEN** the user starts dragging local branch `feature/token-refresh` past the drag threshold
- **WHEN** the pointer moves onto bare commit row `a4e2c19` and then moves onto bare commit row `c3f91a2`
- **THEN** commit row `a4e2c19` shows the neutral wash and dotted inset drop highlight while hovered, smoothly clears when the pointer leaves, and commit row `c3f91a2` becomes the sole highlighted commit row

#### Scenario: Dragging a local branch over another branch pill
- **GIVEN** the user is dragging local branch `feature/token-refresh`
- **WHEN** the pointer hovers over the `fix/race-cleanup` ref pill (or its navigator row)
- **THEN** `fix/race-cleanup` receives the active ref drop highlight, its enclosing commit row does not also show the bare-commit highlight, and other non-hovered ref pills remain quiet

#### Scenario: Dragging a remote-tracking branch over a bare commit row
- **GIVEN** the user is dragging remote-tracking ref `origin/develop`
- **WHEN** the pointer moves over a bare commit row (which only accepts local branches)
- **THEN** the commit row does not receive the active drop highlight

#### Scenario: Hovering an invalid nested ref never falls through to its enclosing commit row
- **GIVEN** the user is dragging local branch `feature/token-refresh` (or remote-tracking ref `origin/develop`)
- **WHEN** the pointer hovers over an invalid nested ref pill inside a commit row (such as `feature/token-refresh` itself, or `origin/main` while dragging `origin/develop`)
- **THEN** neither the invalid ref pill nor its enclosing commit row receives the active drop highlight, and releasing opens no action menu

#### Scenario: Scrolling during drag updates the active target and ghost without pointer movement
- **GIVEN** the user is dragging local branch `feature/token-refresh` and holds the pointer stationary over commit `a4e2c19`
- **WHEN** the graph container scrolls so commit `c3f91a2` moves under the stationary pointer
- **THEN** commit `a4e2c19` loses its active drop highlight, commit `c3f91a2` becomes the active drop highlight, and the ghost updates to `feature/token-refresh → c3f91a2` without additional pointer movement

### Requirement: Dragged source affordance dims in place during drag

While a branch drag is active, the source element from which the drag started MUST be visually dimmed in place so the user can tell which ref was picked up.

#### Scenario: Drag crosses movement threshold
- **GIVEN** the user presses down on the `feature/token-refresh` pill
- **WHEN** the pointer moves past the drag threshold
- **THEN** the `feature/token-refresh` source pill dims in place with a dashed outline until the drag ends

#### Scenario: Click without dragging does not dim the source
- **GIVEN** the user clicks on the `feature/token-refresh` pill without crossing the drag threshold
- **WHEN** the pointer is released
- **THEN** the source pill never dims and no drag feedback appears

### Requirement: Target-aware floating drag ghost follows the pointer

While a branch drag is active, GitLane MUST render a non-interactive floating drag ghost near the pointer showing the dragged ref name and, over a valid drop target, that target's identifier (short SHA or ref name). The ghost target MUST always match the destination opened on release. Both labels MUST truncate with ellipsis within a viewport-bounded max width so long branch names stay contained in narrow windows, and the ghost MUST NOT intercept pointer hit-testing.

#### Scenario: Ghost updates live as the pointer enters and leaves valid targets
- **GIVEN** the user is dragging local branch `feature/token-refresh`
- **WHEN** the pointer moves over bare commit `a4e2c19`, then over branch pill `fix/race-cleanup`, then over empty chrome outside any target
- **THEN** the floating ghost displays `feature/token-refresh → a4e2c19`, then `feature/token-refresh → fix/race-cleanup`, and then `feature/token-refresh` without a target chip

#### Scenario: Long branch names remain contained in narrow windows
- **GIVEN** the user is dragging a branch with a very long name onto another long-named branch inside a narrow viewport
- **WHEN** the floating ghost renders near any viewport edge
- **THEN** the ghost stays within the viewport width and truncates the source and/or target labels with ellipsis instead of overflowing

#### Scenario: Ghost target matches the action menu destination on release
- **GIVEN** the floating ghost displays `feature/token-refresh → a4e2c19`
- **WHEN** the user releases the pointer
- **THEN** coordinate hit-testing resolves the same commit `a4e2c19` and opens the drop action menu targeting `a4e2c19`

### Requirement: All drag feedback cleans up on every drag termination path

When a drag ends by drop, release outside a target, `Escape`, `pointercancel`, window `blur`, repository switch, or external drag-state reset, GitLane MUST immediately remove the floating ghost and clear all active-target and drag-source visual attributes so no stale highlights or orphaned elements remain.

#### Scenario: Pressing Escape mid-drag over a commit row
- **GIVEN** the user is dragging `feature/token-refresh` over commit `a4e2c19` with both the active row highlight and floating ghost visible
- **WHEN** the user presses `Escape`
- **THEN** the floating ghost is removed from the DOM, commit `a4e2c19` loses its active drop highlight, and `feature/token-refresh` restores its normal appearance

#### Scenario: Switching repository tabs mid-drag
- **GIVEN** the user is dragging `feature/token-refresh` over commit `a4e2c19`
- **WHEN** the active repository changes mid-drag
- **THEN** the drag aborts, the floating ghost is removed, and all active-target and drag-source markers are cleared
