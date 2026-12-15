# Spec Delta

## Purpose

Defines virtualized scroll buffering, overscan-independent auto-pagination timing, frame-synchronized swimlane canvas painting, stable canvas backing-store sizing, and low-overhead commit row rendering so fast scrolling on large repositories stays visually continuous without blanking, stale frames, or ref-rail/localization regressions.

## ADDED Requirements

### Requirement: Virtualized history buffers enough rows beyond the viewport to absorb fast scroll bursts

The commit history list MUST remain bounded to a virtualized window on large repositories while pre-rendering at least 24 overscan rows above and below the visible viewport (clamped to the start and end of history) so fast mouse-wheel scrolling does not expose blank unmounted scroll surface before the next render commits.

#### Scenario: Large repository mounts a bounded window with generous overscan
- **GIVEN** a repository with 10,000 commits open in a viewport displaying 10 rows
- **WHEN** the commit history renders at the top of the list and then scrolls to the middle of history
- **THEN** the list mounts the visible rows plus up to 24 overscan rows on each available side, remains far below the total commit count, and unmounts rows outside the active window

#### Scenario: Small repository mounts every row without exceeding history length
- **GIVEN** a repository whose total history has fewer rows than the visible viewport plus overscan
- **WHEN** the commit history renders
- **THEN** every row in the history mounts once without duplicate or placeholder rows

### Requirement: Automatic history pagination triggers from the visible viewport rather than overscan

Automatic prefetching of older truncated history MUST evaluate proximity to the trailing boundary using the visible viewport's bottom row and visible viewport height rather than overscan rows, so increasing rendering overscan does not cause premature history page requests or misclassify scrollable lists as fully fitting on screen.

#### Scenario: Scrolling stops outside the prefetch lead of the end of truncated history
- **GIVEN** a truncated repository with 300 loaded commits open in a 10-row viewport with 24 overscan rows
- **WHEN** the user scrolls so the visible bottom row is more than one visible viewport plus a fixed 24-row runway above the trailing row (even though overscan rows are mounted past it)
- **THEN** GitLane does not dispatch an automatic history page request until the visible bottom row enters that prefetch lead

#### Scenario: Visible bottom row enters the prefetch threshold
- **GIVEN** a truncated repository with 300 loaded commits open in a 10-row viewport
- **WHEN** the user scrolls so the visible bottom row is within one visible viewport plus the 24-row runway of the trailing row
- **THEN** GitLane dispatches the next history page request

### Requirement: Swimlane canvas stays stably sized across the full scroll range

For a fixed viewport height, row density, and graph width on a scrollable history, the swimlane canvas MUST maintain a constant height across scrolls from the top edge through the middle to the bottom edge so scrolling through the top or bottom overscan ramps never reallocates or clears its backing store. The canvas MUST still cover every mounted virtual row and never extend past the total history surface height.

#### Scenario: Scrolling away from the top of history does not resize the swimlane canvas
- **GIVEN** a scrollable commit history rendered at scroll position 0
- **WHEN** the user scrolls past the top overscan region into the middle of history and then to the bottom of history without resizing the window or changing row density
- **THEN** the swimlane canvas keeps the exact same CSS and backing-store height throughout the scroll, performs zero backing-store dimension writes during scroll, and stays aligned over every mounted virtual row

#### Scenario: Short history clamps the swimlane canvas to the history surface height
- **GIVEN** a repository whose total history height is smaller than the full overscan canvas window
- **WHEN** the commit history renders
- **THEN** the swimlane canvas height equals the history surface height and starts at offset 0

#### Scenario: Window resize or density change updates the swimlane canvas size
- **GIVEN** a scrollable commit history with an active swimlane canvas
- **WHEN** the user changes row density or resizes the history viewport height or graph column width
- **THEN** the swimlane canvas updates its dimensions to cover the new visible window and overscan buffer

### Requirement: Swimlane canvas repaints synchronously with its viewport position

Whenever the swimlane canvas moves to a new vertical offset during scroll, its bitmap MUST repaint before browser paint in the same commit as its repositioned container so the user never sees a frame where stale swimlanes are shifted to the new offset or blanked.

#### Scenario: Fast scroll jump aligns swimlanes and commit rows in the same frame
- **GIVEN** a scrollable commit history with painted swimlane edges and commit nodes
- **WHEN** the virtualized window shifts to a new vertical offset during scroll
- **THEN** the canvas container position and the repainted swimlane bitmap match the new vertical offset before the browser paints the frame

### Requirement: Bare commit rows isolate layout and paint while ref-bearing rows preserve stacking and live localization

Bare commit rows (no refs, detached worktrees, or detached HEAD) MUST omit ref-cluster rendering and branch-cell mask/expansion styling while isolating layout and paint. Ref-bearing rows MUST omit layout/paint containment so expanded branch pills stay above column resize handles without clipping. Mounted commit dates and tooltips MUST update live on UI language changes.

#### Scenario: Commit with refs or detached worktrees keeps full stacking and overflow
- **GIVEN** a commit row with long or multiple branch, tag, detached HEAD, or detached worktree pills and the Branch / Tag column visible
- **WHEN** the row is hovered, focused via keyboard, or a branch pill is dragged across a column boundary
- **THEN** the row omits layout/paint containment, expanded pills paint above column resize handles without clipping or pointer interception, and drag initiation works normally

#### Scenario: Bare commit without refs renders cleanly without ref-cluster or mask overhead
- **GIVEN** a commit row that has no refs, no detached worktrees, and is not a detached HEAD
- **WHEN** the row renders during scrolling
- **THEN** it aligns identically across all visible columns, omits ref-cluster pills and branch-rail fade/expansion mask rules, and isolates layout and paint within the row

#### Scenario: Switching UI language updates mounted commit dates and tooltips immediately
- **GIVEN** commit rows are already mounted in the commit history with the Date / Time column visible
- **WHEN** the user changes the application language without scrolling or remounting the list
- **THEN** the displayed commit date labels and full-timestamp tooltips update to the newly selected locale immediately
