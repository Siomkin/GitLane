# Architecture Rules — React frontend (`src/`)

Frontend-specific rules. Read [architecture-rules.md](architecture-rules.md) first — the
**IPC contract** (Rule 1) governs how the frontend talks to Rust (`invoke()` only via
`lib/api`, never from a component).

> **Rule tiers — know what enforces each rule.**
> - **Tier 1 — invariants:** the import boundaries in §1–2, mechanically enforced by
>   `oxlint.config.ts` (GL-58) and `tsc`. Breaking one fails CI.
> - **Tier 2 — architecture:** error boundaries and IPC validation (GL-56/57) and the
>   decomposition guidance in §4. Reviewer-enforced; breaking one should fail review.
> - **Tier 3 — style:** taste (e.g. arrow-vs-`function`, see §2). Neither linted nor
>   mandated — internal consistency is the only ask.

---

## 1. State — Zustand, split by concern

Stores are split so churn in one domain never re-renders another. Put new state in the store
that owns its concern:

- `store/repo.ts` — git domain state (repo, graph, branches, worktrees, stashes, working
  changes, selection).
- `store/pulls.ts` — PR list + the normalized per-PR resource record (`prResources`:
  detail/checks/diff/threads/commits, each `{ data, slots, errors }`, loaded via the
  shared lazy loader in `store/pullsResource.ts`; GL-364).
- `store/accounts.ts` — provider-aware account metadata + the **per-remote
  clone/fetch/pull/push transport auth** (GL-129+). GitHub remotes can resolve to a `gh`
  account ref; GitLab/Bitbucket/Azure/Cursor Origin and other HTTPS remotes use URL
  usernames plus system credential helpers / GCM; SSH uses keys. Origin PR auth is the
  `origin` CLI session (`prAccountRef()` is null). Does **not** own the commit identity;
  binding never writes `user.name`/`user.email`.
- `store/identities.ts` — **identity cards** (GL-130): saved name/email (+ optional signing)
  entries and how one applies to the open repo's local git config, plus the per-repo+card
  custom-email override. Owns commit identity; git config is the source of truth (the
  effective identity is read back into `accounts.ts`'s `repoIdentity`). Accounts are not an
  identity kind and never prefill a card.
- `store/ui.ts` — view/chrome state (composer over `store/ui/` slices: appearance,
  panels, menus, dialogs, navigator, prView, graphFilter, historySearch, terminalChrome,
  updatePrefs, reviewNotes, toasts, tooltip, composer, viewRouting, windows, settings,
  repoLabels). View prefs persist; transient overlays and git data do not.
- `store/notifications.ts` — toast / notification queue.
- `store/commitAgentMessages.ts` — cached commit-agent instruction defaults.
- `store/terminals.ts` — integrated terminal session chrome.
- `store/updates.ts` — updater channel / available-update state.
- `store/acpAgents.ts` — ACP agent session state.
- `store/selection.ts` — **pure** helpers (no Zustand, no IPC).

**Rules:**
- **Git/domain async actions live in the store** and call Rust through `lib/api` — never
  `invoke()` directly, never ad hoc git orchestration in a component. If a component needs repo
  data, it calls a store action; it does not import `api` to invent a second data path.
- **Cross-store reads are one-shot `getState()` calls inside actions**, never reactive
  `useX()` subscriptions across stores. That single rule is what keeps re-renders contained.
- **Store actions own state transitions — no `useEffect` whose body is only store/state
  writes.** An effect shaped `useEffect(() => { if (x) setY(…) }, [x])` is a transition hiding
  in a component: it fires a render late, is untestable without mounting, and usually means the
  state it writes lives in the wrong place (React's "you might not need an effect"). Put the
  transition in the action that *causes* it. Precedents (GL-155): `revealCommit`/`revealStash`
  surface the history tab themselves; `refresh` calls `ui.onWorkingTreeClean()` where it
  publishes an empty change set; the repo lifecycle calls `ui.onRepoSwitched()` at every point
  the displayed repo identity changes — `App.tsx` no longer effect-syncs any of this. A
  corollary: cross-cutting resets get **one named transition action** (`onRepoSwitched`,
  `returnToGraph`) rather than callers composing individual setters — new transient state then
  has exactly one place to join the reset. Effects remain for genuinely external work:
  subscriptions, event listeners, timers, measurement (`useRepoWatcher`, `useWorkspaceEscape`).
- **Pure logic (no IPC, no Zustand) goes in `selection.ts`-style modules or `lib/`** so it's
  reusable and trivial to test.
- **Shared string discriminants are typed constants, not repeated literals.** When an action,
  status, mode, or pending key is written and compared in more than one place, define one
  exported `as const` object and derive its union type from that object. Callers use the named
  members for writes and comparisons so renames fail at compile time and refactors cannot leave
  stale magic strings behind. Keep a literal inline only when it is local to one expression or
  is an external wire value already typed by the API contract.
- **Don't widen a store with another concern's state.** If graph churn would flicker your new
  state, it's in the wrong store — extract a slice (the `accounts.ts` split out of `ui.ts` is
  the precedent). But **don't pre-split a cohesive store** — see §4.
- Account bindings persist only frontend-safe refs (`provider`, `host`, `accountId`, `login`).
  Never put tokens, OAuth codes, keychain locators, or raw provider credentials in Zustand or
  localStorage.

**Allowed `api` import sites:**
- `src/lib/api/*` owns raw `invoke()`.
- `src/store/*` owns domain data loading and mutations.
- A feature hook may import `api` only when it owns an isolated external resource/session that
  is not repo state, such as the PTY terminal session, and the hook is the boundary consumed by
  components. Name the hook as the boundary and test it or its pure helpers.
- A component may import `api` only for a deliberately local, disposable preview/probe that does
  not update shared app state. Add a short comment explaining why it is not a store action.

Anything else is a smell: move the call into a store action or feature hook before adding more
UI around it.

These boundaries are **lint-enforced** (`oxlint.config.ts`, GL-58): raw `invoke` only in
`src/lib/api/*`, and the `api` object only in stores, `lib/api`, or a site that opts out with an
explicit `// eslint-disable-next-line no-restricted-imports -- <reason>` — which is exactly how
a feature-hook or component-probe exception above documents itself.

### Import direction

A module imports only from its own layer or a layer **below** it. Cross-folder imports always use
the `@/` alias, so the direction is visible in the specifier:

| Layer (low → high) | Must not import | Enforced by |
|---|---|---|
| `lib/` (including `lib/api`) | `store`, `hooks`, `features`, `components`, `app-shell` | `LIB_PURITY` |
| `store/` | `hooks`, `features`, `components`, `app-shell` | `STORE_PURITY` |
| `hooks/` | `features`, `components`, `app-shell` | `HOOKS_PURITY` |
| `components/ui/` (beside `store`: `lib` + generic hooks only) | `store`, `features`, `lib/api` | `UI_PURITY` |
| `features/`, `components/chrome`, `navigation/` | `app-shell` | convention |

Features may import other features, but only one way: if `changes` uses `review`, `review` must not use
`changes`. Move the shared piece to the feature that is imported, or to `lib/` when it is pure. Tests are exempt.

The groups live in `oxlint.config.ts` and apply to **type-only imports too**: a `lib` type that
names a store type still makes `lib` unreadable without the store. When a lower layer needs a
type or pure helper that lives higher up, move the declaration down and re-export it from its
old home — `Theme` is declared in `lib/theme.ts` and re-exported by `store/ui/appearance.ts`;
`AiActionScope` lives in `lib/aiActionScope.ts` and is re-exported by the agents feature.

**Stores have a direction too.** Inside `src/store` a store imports only stores to its
**left**:

```text
leaves (notifications, terminals, operation, selection, toolProbes)
  <  ui  <  accounts  <  pulls  <  identities  <  repo
```

`repo` is on top because the repo lifecycle already fans out to every other store on
open / switch / close. A slice never imports its own facade either — it uses the `set` / `get`
its `create*Actions(set, get)` creator receives. Lint-enforced per store (`STORE_DIRECTION` in
`oxlint.config.ts`).

A lower store still legitimately needs two things from above: *which repo is open right now*
and *"refresh yourself, I changed something you show"*. Those go through the one sanctioned
upward channel, `src/store/links.ts` — a module with no runtime imports that `repo.ts` and
`pulls.ts` bind right after `create()`:

| Link | Bound to | For |
|---|---|---|
| `storeLinks.openRepo()` | live `{ summary, remotes, forge }` of `useRepo` | reads and post-`await` "still the open repo?" guards |
| `storeLinks.refreshRepo(opts)` | `useRepo.getState().refresh` | e.g. after a PR write |
| `storeLinks.listRemotes()` | `useRepo.getState().listRemotes` | after an account changes a remote |
| `storeLinks.reloadPulls()` | `usePulls.getState().loadPullRequests` | after an account or PR-filter change |

`openRepo()` is a **getter, not a copy**: call it at the point you need the value and never
hold its result across an `await` — a guard that compares a hoisted snapshot with itself always
passes. The list is **closed at these four** (`links.test.ts` pins the keys); anything richer
belongs in the higher store, calling down. Unbound (a store under test that never imports the
store above) the links report "no repo open" and no-op, which is what lets a lower store be
tested without the rest of the graph — bind `storeLinks.openRepo = () => fixture` in the test.

**No runtime import cycle.** Lint sees one import at a time; a cycle is a property of the whole
graph, so `bun run cycles` (`scripts/check-import-cycles.mjs`, run in CI beside lint) builds the
runtime import graph — `import type` / `export type` excluded — and fails when a file that is
not in `scripts/import-cycle-baseline.json` is part of one. The baseline is empty: the one knot
it was introduced to ratchet (every domain store importing every other) is gone. Keep it empty
— do not add a file to it to get a PR green; move the shared piece down a layer, or, between
stores, use a link.

## 2. Components & styling

- **Placement mirrors role:**
  - `components/ui/` — reusable, **domain-free** primitives (no store imports, no git
    concepts). If it knows about commits or PRs, it doesn't belong here. Lint-enforced
    (`oxlint.config.ts`, GL-58): no `store`/`features`/`lib/api` imports.
  - `chrome/` — window chrome + overlays. `navigation/` — branch navigator + PR list.
  - `features/<vertical>/` — cohesive feature workspaces (graph, changes, review,
    pull-requests, terminal). New feature UI gets its own `features/` folder, not a dump in
    `chrome/`.
- **Components and hooks may be `function` declarations *or* arrow-function consts** —
  both are idiomatic here and neither is enforced (Tier 3). `function Foo()` is the
  de-facto house style across the feature layer (`features/*`, which is `function`-first
  better than 2:1); arrow consts are common in `chrome/` and `components/ui/`. The one
  firm rule is **consistency within a file**: match the style already established in the
  file you're editing and don't mix the two in one (`components/ui/icons.tsx`, a uniform
  file of `function *Icon` data exports, is the clearest single-style example). Don't do a
  drive-by conversion of a file from one style to the other.
- **Default to one component per file; group a cluster into a folder module.** A file that
  holds a container *plus* its sub-components *plus* a `derive/map/view` helper is the smell —
  split it into a folder up front, not after it grows. The per-menu split is **done**:
  `src/components/chrome/overlays/menus/` holds `src/components/chrome/overlays/menus/index.ts`,
  the exclusive-slot menus (`src/components/chrome/overlays/menus/CommitContextMenu.tsx`,
  `src/components/chrome/overlays/menus/BranchContextMenu.tsx`,
  `src/components/chrome/overlays/menus/FileContextMenu.tsx`, …), and kind-specific folders
  (`src/components/chrome/overlays/menus/branch-context-menu/`,
  `src/components/chrome/overlays/menus/file-context-menu/`). Other precedents: `src/components/navigation/branch-navigator/` and
  `src/components/chrome/action-bar/`: a thin container (`src/components/chrome/action-bar/ActionBar.tsx`)
  + one file per presentational sub-component (`src/components/chrome/action-bar/SegTab.tsx`, `src/components/chrome/action-bar/ToolbarAction.tsx`,
  `src/components/chrome/action-bar/provider-indicator/ProviderIndicator.tsx`, `src/components/chrome/action-bar/Separator.tsx`) + pure logic with a co-located test
  (`src/components/chrome/action-bar/provider-indicator/model.ts` + `src/components/chrome/action-bar/provider-indicator/model.test.ts`) + an `src/components/chrome/action-bar/index.ts` barrel. Reach for this
  shape from the start. Co-locating a sub-component is reserved for a *single, trivial, purely
  presentational* leaf. Two or more leaves, any hook, any helper with logic, or any store/API
  wiring means separate files.
- **Subscribe narrowly:** one field per `useStore((s) => s.field)` call, so a component
  re-renders only on the slices it uses. Don't destructure the whole store.
- **Styling is Tailwind, class-based dark mode.** Compose conditional classes with `cn()`
  (`lib/cn.ts`); reach for shared tokens (`focusRing`, `lib/ui.ts`, `palette.ts`) instead of
  hardcoding. Every interactive element needs its `dark:` variant and a focus ring — copy a
  sibling component.
- **Every dialog is a `ModalFrame`** (`chrome/overlays/dialogs/frame.tsx`, GL-350). The frame
  owns the whole modality contract — `role="dialog"` + `aria-modal` + an accessible name
  (`label` or `labelledBy`), the Tab focus trap, Escape (arbitrated across open dialogs by
  mount order), and backdrop-click dismissal. Do **not** hand-roll any of those in a dialog:
  no `useFocusTrap` call, no `window` Escape listener, no `fixed inset-0`
  backdrop. Pick a stacking layer from `DIALOG_LAYER` and a treatment from `DIALOG_SURFACE`
  rather than a literal `z-[…]`/background class. A window that raises a nested overlay
  passes `active={false}` so one Escape doesn't tear down both; a long-running dialog passes
  `backdropDismiss={false}` mid-run. Add every new dialog to `overlays/modality.test.tsx`.
- **Every menu is `components/ui/menu.tsx` and every popover is `components/ui/popover.tsx`**
  (Base UI). They own positioning, dismissal, keyboard movement and focus return; do not
  hand-roll any of those or write `role="menu"` yourself. One action or toggle per row is a
  menu; mixed controls, form fields or free text is a popover. Menus opened at a point use
  `ui/PointMenu` — the store-driven context menus get it through `MenuPanel`. `cn` does not
  resolve conflicting utilities, so width, padding and surface come from the caller. A
  popover opened inside a dialog passes `positionerClassName="z-[90]"`.
- **Non-React helpers go in `lib/`** (`paths.ts`, `highlight/` (`src/lib/highlight/`), `prs.ts`), not inline.
  View-model mapping (e.g. PR shaping in `prs.ts`) is a `lib/` job, not a component's.
- History row virtualization is owned by `@tanstack/react-virtual`; keep graph
  canvas clipping synchronized to its virtual items instead of adding another
  scroll/resize observer or custom list-window implementation.
- **Graph layout is Rust's — one documented exception.** `features/graph/rows/model/historyRows.ts`
  places stashes whose base commit is *outside* the loaded graph window: a row by timestamp
  interleave and a marker lane from its own occupancy scan, plus the `StashConnector` that
  rejoins them. Rust (`git/graph/stashes.rs`) deliberately leaves those stashes out, because
  their anchor depends on the frontend's merged row list (commits plus `listStashes`). So
  their lanes can exceed `graph.laneCount`, and every width consumer must also read
  `maxMarkerLane`. Nothing else in the frontend may place rows or lanes. Changing stash
  placement (tie rule, lane reservation, rejoin policy) means changing both sides; moving
  this into Rust is a possible follow-up (A6-2).

**Default folder shape for non-trivial UI.** Five kinds of file, each with one job — this is
the vocabulary to use when describing a split:

```text
features/<feature>/
  <Feature>.tsx          container — selects store state, owns layout, dispatches actions
  rows/ | components/    presentational leaves, ONE PER FILE (Row, Header, EmptyState, Footer)
  use<Feature>*.ts       hooks — local state/effects that are not shared store state
  <feature>Model.ts      pure utils — mapping, grouping, filtering, eligibility. No React.
  <feature>Model.test.ts the cheap test; render tests cover user-visible branching
  index.ts               the module's public surface
```

Precedents to copy: `chrome/overlays/menus/`, `navigation/branch-navigator/` (which carries exactly this `rows/` folder),
`chrome/action-bar/`, `features/changes/changes-workspace/`.

**There is no `services/` layer, and adding one is wrong here** — the job other codebases give
a service is already owned: **Zustand stores** own domain state and async orchestration, and
**`lib/api/*`** owns the typed IPC calls (§1). "Extract a service" in this tree means *move it
into a store action or a `lib/api` wrapper*. A hook may own an external session directly only
under the documented exception in §1.

Do not wait for a file to become painful before using this shape. If the feature has more than
one reason to change on day one, start with the folder module.

**Quality ratchet for existing debt:**
- New files must follow these rules.
- Touched files should move toward these rules in the same change when the cleanup is local and
  low-risk.
- If a cleanup would become its own refactor, do not hide it inside feature work. Track it as a
  `GL` ticket with the concrete file and reason to split.

---

## 3. Live updates & async hygiene

- Repo mutations are picked up by the filesystem watcher (`watcher.rs` → `repo-changed`,
  debounced per open tab in `hooks/useRepoWatcher.ts`). After a write action, prefer a **`refresh()`** of repo state over
  optimistically hand-patching the store — watcher + refresh keep the UI truthful. Use
  `refresh({ quiet: true })` for background re-syncs and `{ prs: false }` to skip the slow
  `gh` fetch when PRs aren't affected.
- Don't add new polling loops or your own file watchers — extend the existing watcher path.

---

## 4. SOLID & module decomposition — split by responsibility, under a hard size ceiling

Two rules, and a file has to satisfy **both**:

1. **One module = one reason to change.** A short file that mixes fetching, mapping, and
   rendering is wrong however short it is. This is the *how* — it decides where the seam goes.
2. **Size ceiling (§4a).** A file over the ceiling is wrong even when someone can argue it has
   one axis of change. This is the *when* — it decides that a seam must be found.

Responsibility alone was the rule until 2026-08-13, and it lost: "it's all one concern" kept
1000-line files in the tree (`session.rs` reached 1414, `ui.ts` 1429) because the argument is
always available and never falsifiable. The ceiling is the falsifiable half.

### 4a. Size ceiling

Counted per file, excluding co-located `*.test.ts(x)`:

| Lines | Status |
|-------|--------|
| ≤ 200 | Fine. |
| 201–400 | **Look.** Name the pieces in the PR description, or split. |
| > 400 | **Does not merge.** It becomes a folder module — no "one axis of change" defence. |

`bun run sizes` enforces this as a **ratchet**, not a clean sweep: the tree still
carries files over the ceiling, recorded in `scripts/file-size-baseline.json`. The
check fails on a *new* offender or on a recorded one that grew; shrinking one
ratchets the baseline down (`bun run sizes:update`). So "does not merge" binds
what a PR adds, and the backlog comes down file by file.

Exactly three exemptions, all narrow: a **prop-only data file** with no logic
(`components/ui/icons.tsx`), a **generated** file, and a facade that only declares and
re-exports (`lib/api/schemas.ts`, `lib/api/git/types.ts`). The exemptions are listed by
path in the checker — being *named* `types.ts` earns nothing, since a file of declarations
is what the ceiling is for. A store is *not* exempt — see the store row below for the shape
its split takes (same-domain slices, never reactive micro-stores).

The ceiling is about what a reader — human or agent — can hold at once, so it counts the file
as it lands, not the diff. Splitting a 900-line file into two 450s satisfies nothing.

Quality here means:
- **Small public surfaces:** modules export the minimum needed by their siblings.
- **Pure core, impure shell:** parsing, grouping, filtering, menu eligibility, and view-model
  mapping are pure `.ts` functions with tests; components and stores only call them.
- **One data owner:** shared repo/account/PR state has exactly one store action path. Local
  component state is for UI affordances only: open/closed, focused row, draft text, measured
  sizes.
- **Boundary-first tests:** test pure helpers heavily, store actions for async ownership/races,
  and components for the user-visible branch. Do not make a huge component more testable by
  exporting its internals; extract the logic instead.

**Bundle size is not a reason to lazy-load a workspace (measured 2026-10-17).**
`CenterWorkspace.tsx` imports all eight workspaces statically, and that is deliberate. A trial
build that `React.lazy`-loaded ConflictWorkspace, ReviewWorkspace, StackedReview,
PullRequestDetail and RepoFileWorkspace cut the entry chunk from 1,104.96 kB to 795.11 kB
(292.45 → 204.75 kB gzip), but most of that only moved into `FileIcon` (214.14 kB) and
`DiffBody` (30.56 kB) chunks, which the entry still preloads. ConflictWorkspace and
RepoFileWorkspace did not split at all, because `App.tsx` and `RightPanel.tsx` import other
exports from the same feature barrels. The code that actually loaded later was StackedReview
11.11 + ReviewWorkspace 23.06 + PullRequestDetail 40.34 = 74.5 kB, about 65 kB (5.9%)
minified and 14 kB gzip off the eager load. That is below the bar of 10% or 100 kB, so the
change was not made. Measure again before lazy-loading anything, and compare the total eager
JS (entry plus the chunks it preloads), not only the entry chunk.

**A library leaf is a different case, and was measured separately (2026-11-15).** xterm and
the markdown stack (react-markdown, remark, rehype) each sit behind one component, so one
`React.lazy` boundary per library takes the whole vendor chunk off startup: `TerminalLayer`
loads `TerminalBody` on the first open, and `Markdown` loads `MarkdownRenderer` the first time
markdown is shown. Total eager JS went from 2,365 kB to 1,655 kB (655 → 458 kB gzip), a 30%
drop that clears the bar, and `index.html` no longer references `vendor-terminal` or
`vendor-markdown`. The workspace result above still stands: this measurement covers library
leaves only, and does not reopen lazy-loading workspaces.

### What "too big" actually means

A file is too big when it has **more than one axis of change** — when a PR-layout tweak, a
styling change, and a data-fetch change would all edit the same function. Judge by
responsibilities, not lines:

These rows decide **where the seam goes** once §4a has told you a split is due — they never
excuse staying over the ceiling:

| Pattern | Verdict | Why |
|---------|---------|-----|
| A git-domain store that's a thin `create()` composing **same-domain** action slices | **Keep it as one store — its seam is *domain*, never a reactive micro-store. Over the ceiling it splits into same-domain slices, not separate stores** | `repo.ts` is a thin composer over typed slices under `repo/` (`lifecycleActions`/`selectionActions`/`writeActions` + `types`) plus pure siblings (`repo/session.ts` tab persistence, `repoRequests.ts` graph-generation/open-intent tokens + the deferred-refresh queue). Same-domain slices, **not** reactive micro-stores, so cross-store `getState()` chatter is still avoided. New graph-request guards, selection math, persistence helpers, operation labels, or batch rules go to such modules with tests — not into the store body. A slice that outgrows one file splits the same way: `repo/writeActions.ts` is a facade composing eleven per-domain slices under `repo/writeActions/` (GL-341), as `ui.ts` does over `ui/`. |
| A prop-only **data** file (e.g. the SVG icon set) | **Fine — one axis of change** | No logic; it changes only when the data does. `components/ui/icons.tsx` is a long file of prop-only icon exports and is right as one file. |
| A **thin container** that selects state and dispatches to self-fetching sibling views | **Fine** | Each sub-view owns its fetch/render, so it gets its own file and the container keeps only the dispatch. `PullRequestDetail` → `Pr*Tab.tsx` (`PrInfoTab`/`PrDiffTab`/`PrChecksTab`/`PrCommitsTab`) is the model; the working-tree inspector likewise lives in `WorkingInspector`/`CommitInspector`, not one `RightPanel` file. |
| One file holding **two unrelated** views under a single layout-slot name | **Split** | Two axes of change even when each view's internals are clean — a staging inspector and a commit-review inspector don't belong in one file. |
| A single **function** doing fetch + map + paint | **The real smell — extract** | A long file made of many small focused pieces is fine; a long *function* doing too much is not. Push fetch into a store/hook, mapping into `lib/`, leave it rendering (the toolkit below). |
| A non-trivial toolbar/panel | **Folder module — the default shape** | Container + one file per sub-component + a hook + pure `.ts` + co-located test + `index.ts`, built split from the start. Precedents: `chrome/overlays/menus/`, `chrome/action-bar/`, `navigation/branch-navigator/`. |

> The real smell is **a single function/component doing too much**, not a long file made of
> many small, focused pieces.

> **For components, default to splitting.** This codebase's owner treats each sub-component,
> hook, and helper as its own reason to change — so the bar for "co-locate" is high: a *single,
> trivial, purely presentational* leaf may stay inline; **two or more sub-components, or any
> helper with logic, get their own files** in a folder module (container + per-component file +
> hook + pure `.ts` + test + `index.ts`). This is stricter than a pure axis-of-change reading
> on purpose — splitting up front keeps each piece small, arrow-functional, and testable.
> (Stores take the same ceiling but a different seam: same-domain slices behind one
> `create()` — see §1 / the `repo.ts` row — because splitting a store into *reactive* stores
> multiplies cross-store `getState()` chatter.)

> **Promotion trigger — when co-location stops being free.** A co-located sub-component must
> move to its own file the moment it grows its **own data-fetching** — its own `useEffect`,
> its own store slice/subscription, or its own lazy-load + error/loading state. At that point
> it has a distinct *reason to change* (its data source) independent of its siblings, so
> keeping N of them in one file means N axes of change in one file. This is exactly how
> `PullRequestDetail` regressed: four tab bodies (`InfoTab`/`DiffTab`/`ChecksTab`/`CommitsTab`),
> each with its own `loadPr*` effect, accumulated in one oversized file before being split into
> `Pr*Tab.tsx` siblings. Reused-elsewhere is **not** the only promotion trigger (§-toolkit item
> 5) — a self-fetching tab gets its own file even if it's used once.

### The decomposition toolkit (what this codebase already uses)

When a component genuinely has multiple responsibilities, reach for these — in order of
preference — instead of leaving a god-component or inventing a new abstraction:

1. **Extract a custom hook** (`hooks/`) for stateful logic / effects shared by ≥2 components
   or a gnarly effect in one. Precedents: `useLazyDiffs` (keyed diff cache),
   `useWorkspaceEscape`, `useRepoWatcher`. The hook receives a `fetcher` when possible; raw
   `invoke` still stays in `lib/api`.
2. **Extract a pure helper** (`lib/`) for transforms/mapping with no React and no IPC
   (`prs.ts`, `paths.ts`, `selection.ts`). Testable in isolation.
3. **Move async orchestration into a store action**, not the component (§1).
4. **Split container vs presentational:** a leaf takes props and renders; data wiring lives in
   the container/workspace. Memoize hot presentational leaves (`React.memo(UnifiedLine)`,
   `useMemo(highlight(...))` in `DiffBody`).
5. **Co-locate small sub-components** in the same file before creating new files — *while they
   stay purely presentational* (props in, JSX out). Promote a sub-component to its own file
   when **either** it's reused elsewhere **or** it grows its own data-fetching (its own
   `useEffect` / store slice / lazy-load state — the promotion trigger above). A container that
   dispatches between several self-fetching sub-views keeps only the dispatch; each sub-view is
   its own file (the `PullRequestDetail` → `Pr*Tab.tsx` shape).
6. **Extract a store slice** only when a store mixes domains (the `accounts.ts`-from-`ui.ts`
   precedent) — by domain, never to hit a line count.

### SOLID, concretely in this codebase

- **S — Single Responsibility:** one module, one axis of change. `icons.tsx` = icon data;
  `repo.ts` = git-domain actions; `prs.ts` = PR view-model mapping. A component that *fetches +
  maps + paints* is three axes → push fetch into a store/hook, mapping into `lib/`, leave it
  rendering.
- **O — Open/Closed:** extend by adding, not editing the consumer. New lane colors go in
  `palette.ts` and the canvas painter consumes the `color` index unchanged; a new command
  follows the four-layer pattern rather than special-casing an existing one.
- **L — Liskov:** keep contracts uniform. Every `api` wrapper has the same `invoke<T>` shape;
  `FileStatus` is a closed union; a presentational component honours its prop contract for
  every input (handle empty/error/loading, don't crash on an unexpected status).
- **I — Interface Segregation:** depend only on what you use. Per-concern stores +
  one-field-per-selector mean a component never re-renders on state it doesn't read.
  `components/ui/` primitives are prop-only and domain-free.
- **D — Dependency Inversion:** depend on the boundary, not the detail. Components/stores
  depend on the `api` abstraction (`lib/api`), never on `invoke`/Tauri directly; `useLazyDiffs`
  takes a `fetcher` rather than importing `invoke`.

### Don't cargo-cult it

- **A split still has to land on a real seam.** The ceiling (§4a) says *that* a file must be
  split; it never says where. Chopping a file at line 400 into `Foo1.tsx`/`Foo2.tsx`, or
  hoisting three unrelated helpers into a `misc.ts`, satisfies the count and fails the review —
  as does a speculative `src/types/` folder. When a file is over the ceiling and no seam is
  visible, that *is* the finding: the module does more than its name admits, and naming the
  pieces is the work. Extracting a genuinely separate concern — `repo/session.ts` /
  `repoRequests.ts` out of `repo.ts` — is the move to copy.
- **Don't extract a one-off** into a "reusable" hook/component used once — that's
  abstraction-for-its-own-sake. Extract on the **second** real use, or immediately when it
  creates a pure/testable boundary or removes a genuine multi-responsibility tangle.
- **Leaf rows reading stores directly is fine at this app size** — don't blanket-prop-drill.

### Review gate for frontend changes

Before approving a React change, ask these in order:

1. Does every shared repo/account/PR data mutation enter through exactly one store action?
2. Are parsing, grouping, filtering, menu eligibility, and view-model mapping extracted into
   pure modules with focused tests?
3. Does each component file have one reason to change, or is it mixing container wiring,
   effects, helpers, and rendering?
4. Are `api` imports limited to `src/lib/api/*`, stores, or an explicitly documented local
   preview/probe/session boundary?
5. Did the change add or update tests at the cheapest useful boundary: pure helper first,
   store action for async ownership, render test for visible branching?
6. Does every new import point downward (§1 Import direction), and does `bun run cycles` still
   report no added file?

> Track concrete decomposition work as GitHub issues and reference the number in the commit
> and PR title — don't accumulate standing "refactor plan" docs that drift out of sync with the
> code (the rules here are the durable guidance; the issues are the backlog).

---

## Anti-patterns (frontend)

- ❌ A container file that also defines its sub-components *and* a `derive/map/view` helper
  inline — split into a folder module (container + per-component files + hook + pure `.ts` +
  co-located test + `index.ts`), like `chrome/overlays/menus/` or `chrome/action-bar/`.
- ❌ `invoke()` / repo fetch / git logic inside a component (go through `lib/api` + a store action).
- ❌ A `useEffect` whose body is only store/state writes (a state-syncing effect) — put the
  transition in the action that causes it (§1).
- ❌ Cross-store reactive subscriptions; dumping unrelated state into a store.
- ❌ An upward import (`lib` → `store`, `store` → `features`/`hooks`, `hooks` → `features`), even
  type-only, or a new file in a runtime import cycle — move the shared piece down a layer
  (`LIB_PURITY` / `STORE_PURITY` / `HOOKS_PURITY` in `oxlint.config.ts`; `bun run cycles`).
- ❌ A store importing a store to its right (`accounts` → `repo`, `ui` → `pulls`), a slice importing
  its own facade, a fifth `storeLinks` entry, or `storeLinks.openRepo()` hoisted above an `await`.
- ❌ Domain-aware components under `components/ui/`; hardcoded colors instead of tokens/`cn()`.
- ❌ Splitting a file to hit a line count, or extracting a one-off into a "reusable" abstraction.
- ❌ Keeping multiple *self-fetching* sub-components (each with its own `useEffect` / store slice)
  co-located in one file — promote each to its own file (see §4 promotion trigger). Co-location
  is for purely presentational leaves only.
- ❌ Layout/positioning math in the frontend instead of `graph.rs` (sole exception: the
  out-of-window stash placement in `historyRows.ts`, documented in §2).
