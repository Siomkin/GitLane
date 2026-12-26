# Frontend Architecture, State, Graph, and Watcher

Styling tokens and color roles are mapped in [`DESIGN.md`](../../DESIGN.md).
Frontend rules (SOLID / module decomposition / import direction) live in
[architecture-rules-react.md](../rules/architecture-rules-react.md).

## Graph layout (Rust) & canvas painting (JS)

- `src-tauri/src/git/graph.rs` (and `git/graph/`) owns the layout algorithm: topological DAG
  walk assigning each commit a **lane** via a reservation scheme (each lane holds the oid of
  the parent it waits to render; first parent continues the lane, merges branch into fresh
  lanes). Emits resolved `(row, lane, color)` coordinates and edges.
- The frontend is a dumb painter: `src/features/graph/canvas/GraphLayer.tsx` renders those coordinates
  on a `<canvas>` (cheap redraws at thousands of rows). `src/features/graph/palette.ts` holds geometry
  constants and lane colors (`color` index from Rust is mod'd into the palette). **Never put
  layout logic in the frontend.**
- `HistoryWorkspace` uses `@tanstack/react-virtual` for fixed-height commit, stash, WIP, and
  load-more rows; `GraphLayer` follows the same virtual window so its backing store is bounded
  by viewport + overscan.

## Live updates: the filesystem watcher

- `src-tauri/src/watcher.rs` owns the watch registry and recursively watches the open worktree
  (including `.git`, so terminal commits, checkouts, and staging register).
- `watcher/classification.rs` classifies events and emits `repo-changed`.
- macOS uses FSEvents (directory-level). Bursts are throttled in Rust (300 ms) **and** debounced
  again in the frontend (`src/hooks/useRepoWatcher.ts`, ~400 ms) per open tab before triggering
  a quiet re-sync. Switching repos replaces that tab's watcher.

## Zustand stores (split by concern)

Split so churn in one domain never re-renders another:

- `src/store/repo.ts` — git domain state: open repo summary, graph, branches, worktrees,
  stashes, working changes, selection. All async actions call through `lib/api`.
- `src/store/pulls.ts` — PR list + normalized per-PR resource record (`prResources`:
  detail/checks/diff/threads/commits, each `{ data, slots, errors }` keyed by PR number, loaded
  via `pullsResource.ts`; GL-349/GL-364).
- `src/store/accounts.ts` — `gh` account list + per-remote transport-auth resolution (GL-129+);
  mirrors default GitHub remote binding for PRs. Does **not** own commit identity.
- `src/store/identities.ts` — identity cards (GL-130) applied to local git config + per-repo+card
  custom-email override. Git config is source of truth; effective identity is read back into
  `accounts.ts`'s `repoIdentity`.
- `src/store/ui.ts` — view & chrome state (composer over `src/store/ui/` slices: `appearance`,
  `panels`, `menus`, `dialogs`, `navigator`, `prView`, `graphFilter`, `historySearch`,
  `terminalChrome`, `updatePrefs`, `reviewNotes`, `toasts`, `tooltip`, `composer`, `viewRouting`,
  `windows`, `settings`, `repoLabels`). One exclusive `menu: OpenMenu | null` slot (`openMenu`,
  per-kind selectors like `commitMenuOf`, GL-363). View prefs persist; transient overlays and
  git data do not. **Cohesion watch-list:** do not add a new concern here without splitting first.
- `src/store/notifications.ts` — toast / notification queue.
- `src/store/commitAgentMessages.ts` — cached commit-agent instruction defaults (Rust app-data is source of truth).
- `src/store/terminals.ts` — integrated terminal session chrome.
- `src/store/remoteSessions.ts` — per-host SSH session state, queued `ssh-prompt` questions,
  saved SSH connections, open-remote dialog connect & `~/.ssh/config` hosts. Leaf store.
- `src/store/updates.ts` — updater channel / available-update state.
- `src/store/acpAgents.ts` — ACP agent session state.
- `src/store/selection.ts` — pure commit-selection + squash-range helpers (no Zustand, no IPC),
  called by `repo.ts`.

### Store boundaries & import direction

Cross-store reads are one-shot `getState()` calls inside actions, never reactive subscriptions.
Module-level imports go strictly **downward**:
`leaves` < `ui` < `accounts` < `pulls` < `identities` < `repo`.
A lower store reaches a higher one only through `src/store/links.ts` (late-bound leaf with
`openRepo()`, `refreshRepo`, `listRemotes`, `reloadPulls` bound by `repo.ts` and `pulls.ts`
after `create()`). `oxlint` enforces this and the layer order
`lib` < `store` < `hooks` < `features`/`components`; `bun run cycles` keeps the runtime graph
acyclic ([architecture-rules-react.md §1](../rules/architecture-rules-react.md)).

## Layout & feature workspaces

- `src/App.tsx`: `TitleBar` → `chrome/action-bar/ActionBar` (History/PRs toggle, "Checked out" branch
  trigger, Pull/Push/Branch/Stash/Terminal) → resizable grid → global overlays. Shell layout
  and active center view live in `src/app-shell/` (`CenterWorkspace`, `useCenterView`,
  `shellLayout`).
  - **History/Changes**: `center workspace | RightPanel` (no left panel).
  - **PRs**: `navigation/LeftPanel | center workspace` (docked PR list, no right inspector).
- **Branch/worktree/stash navigator** (`navigation/branch-navigator/`): 560px two-pane dropdown
  under the "Checked out" trigger (`navOpen` in `ui.ts`), split into `refs.ts`, `pinning.ts`,
  `navItems.ts` (flat virtualized item model with declared heights), `useNavigatorSections`,
  `useRowActions`, `rows/`, `CategorySidebar`/`NavEmptyState`, and `BranchNavigator.tsx`.
  Picking a ref navigates via `revealCommit`; ordered by `tipTime` with checked-out and
  `pinnedNavRefsByRepo` above.
- **Center workspaces** (`src/features/`, routed by `CenterWorkspace.tsx`):
  - `features/graph/HistoryWorkspace` — commit DAG with resizable columns; branch refs are primary drag sources.
  - `features/changes/changes-workspace/` — multi-file staging/unstaging ("review all").
  - `features/review/ReviewWorkspace` — single-file diff (unified/split); Changes tab's Include
    view renders `features/review/include-diff/IncludeReview` (checkbox per difference + revert,
    backed by `working_file_differences` / `apply_line_range` / `revert_line_range`).
  - `features/review/stacked-review/StackedReview` — all files of one commit in a scrollable review.
  - `features/pull-requests/PullRequestDetail` — PR body, files, lazily-loaded CI checks.
  - `features/conflicts/conflict-workspace/ConflictWorkspace.tsx` — merge/rebase conflict UI.
    `features/conflicts/auto-resolve/` holds the pure rules that settle layout-only conflicts;
    `layoutKeys.ts` decides which differences count as layout.
  - `features/history-inspect/HistoryInspectWorkspace.tsx` — commit/range inspector.
  - `features/repo-files/` — worktree file tree (`FilesPanel`) + `file-workspace/RepoFileWorkspace.tsx`.
- Shared diff renderer: `features/review/diff-view/DiffBody`. Working inspector (`RightPanel` →
  `WorkingInspector`, `changesView` Include / Staging switch) and `CommitModal` live in
  `features/changes/`. Per-file diff caching goes through `hooks/useLazyDiffs`. Keyboard chords
  live in `src/lib/shortcuts/`.
- Directory grouping: `components/ui/` (domain-free primitives, including the Base UI `menu`,
  `PointMenu` and `popover` every menu and popover is built on), `chrome/` (window chrome +
  overlays), `navigation/` (branch navigator + PR list panel), `features/` (cohesive verticals),
  `src/lib/` (non-React helpers: `api/`, `prs.ts`, `highlight/`, `paths.ts`, `ui.ts`, `cn.ts`,
  `palette.ts`).

## Drag-and-drop branch operations

Dragging a branch ref onto another (`HistoryWorkspace` or `BranchNavigator`) sets
`draggingFrom`, and the drop opens the action menu (`src/components/chrome/overlays/menus/`),
which probes `canFastForward` in both directions to offer fast-forward, merge, rebase, or
reset. The chosen op calls the matching `lib/api` write command, then refreshes.
