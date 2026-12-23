# Design

## Context

- **Process & Engine:** Frontend-only (React/TypeScript). No libgit2 read, git CLI write, forge provider, IPC command, or Tauri plugin changes (`docs/tauri-plugin-decisions.md` unaffected).
- **Zustand Stores:** Reads existing state from `useRepo` (`summary?.path`, `selectedFile`, `fileDiffFull`, `compare`, `fileHistory`, `changes`) and `useUi` (`diffWholeFile`, `diffWhitespace`) — no new store slices or actions. Updates `refreshCompare` in `src/store/repoSelection/compare.ts` to reload an unchanged `selectedPath` quietly (without toggling `diffLoading: true` or dropping `diffFull`).
- **Current state:** Single-file diffs already have difference-navigation targets (`diffNavigationTargets`, `resolveFocusTarget`, `findUnifiedFocusRow`, `findSplitFocusRow`) and virtualized centering (`useVirtualScrollRequest` inside `VirtualDiffList`). However, `useHunkNavigation` initializes `index: null` and `IncludeReview` initializes `nav = { path, index: null, edge: null }`, so no initial scroll request fires on open or mode toggle.

## Goals / Non-Goals

**Goals:**
- Center the first changed block automatically when opening or switching single-file text diffs, or when toggling `Changes ↔ Full file`, whitespace mode, or "Show full diff".
- Initialize difference-navigation position to `0` (`1 / N` where displayed) so the first `Next difference` (`Alt+↓`) advances to the second changed block.
- Guarantee background watcher refreshes (`reconcileFileDiff`, working-tree `CompareView` refresh, `IncludeReview` checkbox / `changes` refresh) never re-scroll the viewport, even if external edits shift line indices above the first change.
- Preserve `IncludeReview` cross-file backward entry (`edge: "last"`).
- Leave multi-file `PrDiffList` and keyboard focus untouched.

**Non-Goals:**
- Adding a separate scroll-to-first effect parallel to `diff-hunk-nav`.
- Persisting arbitrary user scroll offsets across file switches.
- Changing Rust diff generation or IPC contracts.

## Decisions

### 1. Opt-in `landOnFirst` option on `useHunkNavigation` (Option A) & explicit key-change reset
- Extend `useHunkNavigation(key, count, enabled, options?: { landOnFirst?: boolean })` so when `landOnFirst` is true and `count > 0`, a fresh `key` initializes state to `{ key, index: 0, requestId: prev.requestId + 1 }` instead of `{ index: null, requestId: null }`.
- **Explicit key-change reset & monotonic `requestId` (`A → B → A` + first-step collision fix):** The current hook derives `sameKey = Object.is(state.key, key)` and only writes `state` on explicit `step()`. With a reusable string `landingKey`, navigating to difference 3 in file A, opening file B without navigating, and returning to file A would match `Object.is(state.key, A)` and restore stale `index: 2`. Furthermore, deriving a virtual `requestId: 1` on top of `state.requestId === 0` would collide with the first `step()`'s `prev.requestId + 1 === 1`, causing `useVirtualScrollRequest` to drop the first step's scroll. To prevent both:
  - Initialize `state` lazily with `{ key, index: landOnFirst && count > 0 ? 0 : null, requestId: landOnFirst && count > 0 ? 1 : 0 }` so the landing `requestId` is stored in `state` (never a derived constant on top of `0`).
  - Explicitly update stored `state` whenever `!Object.is(state.key, key)`, during render (React's adjust-state-on-prop-change pattern) rather than in an effect, so the diff never paints at line 1 before jumping (synchronizing `state.key` to the new `key`, resetting `index` to `landOnFirst && count > 0 ? 0 : null`, and bumping `requestId` when landing). Returning `B → A` is then always a fresh transition that lands on difference 1.
  - Inside `step()`, seed `base` from `landOnFirst && count > 0 ? 0 : null` whenever `prev.index == null` or `!Object.is(prev.key, key)` so the first `step(1)` always advances `0 → 1` with a strictly newer `requestId`.
- When `count === 0` (binary, empty, loading, or whitespace-only empty diff), effective `index` and `requestId` remain `null` — no scroll request is emitted. If `count` later transitions `0 → >0` for the same `key` (async diff finish), land once at `{ index: 0, requestId: prev.requestId + 1 }`, also during render.
- **Index past the end (same `key`):** When a refresh or hunk staging shrinks `count` to a value `> 0` that is `<= state.index`, clamp the effective index to `count - 1` and keep the same `requestId`. Never treat this as a new landing: a background refresh leaves the viewport where it is, the counter shows `N / N`, and `step()` continues from the clamped index. Staging a hunk reloads the diff and remounts its body, so there the view centers on the clamped change. This applies only with `landOnFirst`; `PrDiffList` keeps today's `null` result.
- Because `landOnFirst` defaults to `false`, `PrDiffList` (multi-file PR diff) requires no behavioral change.
- **Alternative considered (Option B):** Falling back to a one-shot landing target in each parent while keeping hook `index: null`. Rejected because it leaves `DiffPane`'s counter at `– / N` on open and causes the first "Next difference" click to re-center block 1 instead of advancing to block 2.

### 2. Stable `landingKey`, `focusScrollKey` decoupling & quiet Compare refresh
- **Watcher-reconcile trap (`focusScrollKey`):** `focusScrollKey(focus)` currently returns `` `${focus.hunkIndex}:${focus.lineIndex ?? "h"}:${focus.requestId ?? 0}` ``. Even with a stable `landingKey`, if an external edit inserts/deletes lines above the first change during `reconcileFileDiff`, `navTargets[0].lineIndex` shifts (e.g. `180 → 182`), mutating `focusScrollKey` and causing `useVirtualScrollRequest` to yank the viewport back to the first change.
- **Fix:** `focusScrollKey` returns `requestId` alone when present (falling back to `hunkIndex:lineIndex` only when absent), so in-place line-index shifts never re-trigger scrolling. No landing key is needed in it: `requestId` only increases within each view, and a remounted list starts with nothing consumed.
- **Compare refresh unmount trap (`compare.ts` + `DiffPane.tsx`):** `refreshCompare` (`src/store/repoSelection/compare.ts`) currently calls `selectCompareFile(selectedPath)` with default `full = false`, which (a) sets `diffLoading: true` — causing `DiffPane` to unmount `VirtualUnifiedDiffBody` in favor of a loading skeleton and wiping `useVirtualScrollRequest`'s component-local `lastConsumedKeyRef`, and (b) downgrades `diffFull` back to `false` after "Show full diff".
  - **Fix in `compare.ts`:** When `refreshCompare` refetches the still-selected path, run a quiet in-place refresh that preserves `Boolean(get().compare?.diffFull)` and does **not** set `diffLoading: true` while `selectedDiff` is already present (mirroring `reconcileFileDiff`). A failed quiet refresh keeps the previous diff on screen.
  - `DiffPane` needs no loading guard: with the store fix, `diffLoading` turns on for an already-shown diff only after a user action.
- **Stable `landingKey` construction (including `repoPath` so repo tab switches never collide while `CenterWorkspace` keeps views mounted):**
  - `ReviewWorkspace`: string key derived from `repoPath`, `selectedFile?.path`, `selectedFile?.source`, active route `surface`, `diffWholeFile`, `diffWhitespace`, and `fileDiffFull` (never `fileDiff` object identity).
  - `DiffPane`: accept an optional `landingKey?: unknown` prop carrying the caller's selection + `diffFull` identity (`CompareView`: `compare.base`, `compare.head`, `compare.selectedPath`, `compare.diffFull`; `FileHistoryView`: `history.selectedOid`, `history.selectedPath ?? history.path`, `history.diffFull`). Inside `DiffPane`, read `diffWhitespace` alongside its existing `diffWholeFile` and `repoPath` and compose the full key whenever `landingKey !== undefined` (falling back to `diff` when omitted) so callers do not duplicate `useUi` subscriptions.

### 3. `IncludeReview` dedicated navigation wiring
- `IncludeReview` owns its own `nav` state over `useFileDifferences` rather than `useHunkNavigation` because it supports cross-file stepping (`edge: "first" | "last"`).
- Key `nav` on ``landingKey = `${repoPath ?? ""}\0${path}\0${wholeFile ? "whole" : "hunks"}\0${diffWhitespace}` `` with default `{ key: landingKey, index: null, edge: "first", requestId: 1 }` and a monotonic `requestId`.
- **Explicit key-change reset (`A → B → A` sidebar fix):** Track `prevLandingKey` separately from `nav.key`. When `landingKey` changes (`prevLandingKey !== landingKey`), keep `nav` if `openFile` already pre-seeded `nav.key === landingKey` (such as `edge: "last"` from cross-file `Alt+↑`); otherwise reset `nav` to `{ key: landingKey, index: null, edge: "first", requestId: nav.requestId + 1 }`. This prevents `A → B → A` sidebar file switches from resurrecting A's prior index without wiping pending `openFile` targets.
- **Ordinary file entry (`onFile`) normalization:** `IncludeReview.tsx` currently calls `openFile(target, null)` for `onFile`, which would store a matching key with `edge: null` and bypass first-change landing. Normalize ordinary file navigation (`onFile`) to `openFile(target, "first")` (and default any `edge: null` transition to `"first"`), preserving `edge: "last"` exclusively for backward difference stepping across files (`onDifference(-1)`).
- **Fallback when `data.differences` is empty (whitespace-ignore & non-splittable diffs):** `working_file_differences` intentionally returns `differences: []` under any whitespace-ignore mode or for non-splittable diffs (renamed, copied, type-changed, truncated), and sets `whole_file` on `FileDifferences` rather than `FileDifferences.diff`. When `differences.length === 0` and `diff` has text hunks, use `diffNavigationTargets({ ...diff, wholeFile: showingWhole })` as the navigation targets (index `0` for `"first"`, last index for `"last"`). Landing **and** stepping use this one list: pass its length, not `differences.length`, to `stepDifference`, otherwise `Alt+↓` would land on change 1 and then skip the file's remaining changes. Checkboxes and the counts label keep reading `differences`. This way toggling whitespace mode or viewing renamed/copied files in `Full file` mode still lands on the first change.
- Pass `requestId` into `focus` (`{ hunkIndex, lineIndex, requestId: current.requestId }`) so toggling Include checkboxes or receiving background `changes` refreshes keeps `scrollToKey` constant and does not re-scroll. If a refresh leaves fewer targets than the current index, clamp to the last one with the same `requestId`, as in Decision 1.

### 4. Size-Ceiling Plan
- `ReviewWorkspace.tsx` (379 lines), `IncludeReview.tsx` (286 lines), and `src/store/repoSelection/compare.ts` (261 lines) are in the 201–400 "look" band (`bun run sizes` hard ceiling: 400 lines).
- Keep additions in `ReviewWorkspace.tsx` to a single small `landingKey` expression + `{ landOnFirst: true }` option (~5 lines, well under 400). No new folder split is required; keep `focusScrollKey` / `HunkFocusTarget` updates inside `src/features/review/diff-hunk-nav/navigation/`.

## Risks / Trade-offs

- **Existing tests asserting initial `index: null`, `Alt+↓` step counts, or `scrollToIndex` call counts:** `useHunkNavigation.test.tsx`, `ReviewWorkspace.hunkNav.test.tsx`, `DiffPane.hunkNav.test.tsx`, `IncludeReview.test.tsx` (`steps through differences and crosses into the next file with the difference-navigation chord`: 2 presses instead of 3), and `contextExpand.ui.test.tsx` will need targeted updates to reflect initial landing at index 0 (first "Next difference" stepping to index 1, and one extra initial `scrollToIndex` call).
- **`Changes` mode initial landing:** In `Changes` mode, `rows[0]` may be a `ContextFoldRow` with hunk 0 at `rows[1]`. Centering `rows[1]` clamps `scrollTop` to `0` (visually unchanged) while still aligning "Next difference" to advance directly to hunk 2.
- **`Unified ↔ Split` switching:** Unmounts and remounts the diff body; because `hunkFocus` holds the active target, the newly mounted body centers on the current change instead of snapping to line 1.
