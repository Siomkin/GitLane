# Spec Delta

## Purpose

Defines virtualized scroll buffering, frame-synchronized swimlane canvas painting, stable canvas backing-store sizing, and low-overhead commit row rendering so fast scrolling on large repositories stays visually continuous without blanking or stale frames.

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

### Requirement: Bare commit rows avoid unnecessary ref-rail work and isolate layout and paint

Commit rows with no refs, no detached worktrees, and no detached HEAD MUST preserve identical layout and column alignment while omitting ref-cluster rendering and branch-cell overflow mask/expansion styling, and commit rows MUST isolate layout and paint containment so mounting rows during scroll minimizes full-surface recalculation.

#### Scenario: Commit with refs or detached worktrees keeps full branch-rail presentation
- **GIVEN** a commit row that carries a branch, tag, detached HEAD, or detached worktree pill with the Branch / Tag column visible
- **WHEN** the row renders and is hovered or focused
- **THEN** the branch rail renders the pills with right-edge fade masking at rest and expands to full width on hover or focus-within

#### Scenario: Bare commit without refs renders cleanly without ref-cluster or mask overhead
- **GIVEN** a commit row that has no refs, no detached worktrees, and is not a detached HEAD
- **WHEN** the row renders during scrolling
- **THEN** it aligns identically across all visible columns, omits ref-cluster pills and branch-rail fade/expansion mask rules, and isolates layout and paint within the row
