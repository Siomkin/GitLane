# Design

## Context

- **Process & Engine:** Frontend-only (React/TypeScript). No libgit2 read, git CLI write, forge provider, IPC command, or Tauri plugin changes (`docs/tauri-plugin-decisions.md` unaffected).
- **Zustand Stores:** Reads existing state from `useRepo` (`selectedFile`, `fileDiffFull`, `compare`, `fileHistory`, `changes`) and `useUi` (`diffWholeFile`, `diffWhitespace`) — no new store slices or actions.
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
- **Explicit key-change reset (`A → B → A` fix):** The current hook derives `sameKey = Object.is(state.key, key)` and only writes `state` on explicit `step()`. If a user navigates to difference 3 in file A, opens file B without navigating, and returns to file A, `Object.is(state.key, A)` becomes `true` again and restores stale `index: 2`. To prevent this, explicitly update stored `state` whenever `!Object.is(state.key, key)` (synchronizing `state.key` to the new `key`, resetting `index` to `landOnFirst && count > 0 ? 0 : null`, and bumping `requestId` when landing). Returning `B → A` is then always a fresh transition that lands on difference 1.
- When `count === 0` (binary, empty, loading, or whitespace-only empty diff), effective `index` and `requestId` remain `null` — no scroll request is emitted. If `count` later transitions `0 → >0` for the same `key` (async diff finish), land once at `{ index: 0, requestId: prev.requestId + 1 }`.
- Because `landOnFirst` defaults to `false`, `PrDiffList` (multi-file PR diff) requires no behavioral change.
- **Alternative considered (Option B):** Falling back to a one-shot landing target in each parent while keeping hook `index: null`. Rejected because it leaves `DiffPane`'s counter at `– / N` on open and causes the first "Next difference" click to re-center block 1 instead of advancing to block 2.

### 2. Stable `landingKey`, `focusScrollKey` decoupling & quiet Compare refresh
- **Watcher-reconcile trap (`focusScrollKey`):** `focusScrollKey(focus)` currently returns `` `${focus.hunkIndex}:${focus.lineIndex ?? "h"}:${focus.requestId ?? 0}` ``. Even with a stable `landingKey`, if an external edit inserts/deletes lines above the first change during `reconcileFileDiff`, `navTargets[0].lineIndex` shifts (e.g. `180 → 182`), mutating `focusScrollKey` and causing `useVirtualScrollRequest` to yank the viewport back to the first change.
- **Fix:** Key scroll-request deduplication on `(landingKey/scrollKey, requestId)` when `requestId` is present (falling back to `hunkIndex:lineIndex` only when `requestId` is absent), so in-place line-index shifts never re-trigger scrolling.
- **Compare refresh unmount trap (`compare.ts` + `DiffPane.tsx`):** `refreshCompare` (`src/store/repoSelection/compare.ts`) currently calls `selectCompareFile(selectedPath)` with default `full = false`, which (a) sets `diffLoading: true` — causing `DiffPane` to unmount `VirtualUnifiedDiffBody` in favor of a loading skeleton and wiping `useVirtualScrollRequest`'s component-local `lastConsumedKeyRef`, and (b) downgrades `diffFull` back to `false` after "Show full diff".
  - **Fix in `compare.ts`:** When `refreshCompare` refetches the still-selected path, run a quiet in-place refresh that preserves `Boolean(get().compare?.diffFull)` and does **not** set `diffLoading: true` while `selectedDiff` is already present (mirroring `reconcileFileDiff`).
  - **Guard in `DiffPane.tsx`:** Keep the existing `VirtualUnifiedDiffBody` mounted when `diff` is already loaded for the same `landingKey` even if `loading` transiently flips `false → true → false`, only showing the full-pane skeleton when there is no diff yet (or when switching to a different `landingKey`).
- **Stable `landingKey` construction:**
  - `ReviewWorkspace`: string key derived from `selectedFile?.path`, `selectedFile?.source`, active route identity (`surface` / commit / range), `diffWholeFile`, `diffWhitespace`, and `fileDiffFull` (never `fileDiff` object identity).
  - `DiffPane`: accept an optional `landingKey?: unknown` prop (falling back to `diff` when omitted). Pass stable keys from `CompareView` (`compare.base`, `compare.head`, `compare.selectedPath`, `compare.diffFull`, `diffWholeFile`, `diffWhitespace`) and `FileHistoryView` (`history.selectedOid`, `history.selectedPath ?? history.path`, `history.diffFull`, `diffWholeFile`, `diffWhitespace`).

### 3. `IncludeReview` dedicated navigation wiring
- `IncludeReview` owns its own `nav` state over `useFileDifferences` rather than `useHunkNavigation` because it supports cross-file stepping (`edge: "first" | "last"`).
- Key `nav` on `landingKey = `${path}\0${wholeFile ? "whole" : "hunks"}\0${diffWhitespace}`` with default `{ key: landingKey, index: null, edge: "first", requestId: 1 }`.
- **Ordinary file entry (`onFile`) normalization:** `IncludeReview.tsx` currently calls `openFile(target, null)` for `onFile`, which would store a matching key with `edge: null` and bypass first-change landing. Normalize ordinary file navigation (`onFile`) to `openFile(target, "first")` (and default any `edge: null` transition to `"first"`), preserving `edge: "last"` exclusively for backward difference stepping across files (`onDifference(-1)`).
- Pass `requestId` and stable scroll key into `focus` (`{ hunkIndex: focused.hunkIndex, lineIndex: focused.lineStart, requestId: current.requestId, scrollKey }`) so toggling Include checkboxes or receiving background `changes` refreshes keeps `scrollToKey` constant and does not re-scroll.

### 4. Size-Ceiling Plan
- `ReviewWorkspace.tsx` (379 lines) and `IncludeReview.tsx` (286 lines) are already in the 201–400 "look" band (`bun run sizes` hard ceiling: 400 lines).
- Keep additions in `ReviewWorkspace.tsx` to a single small `landingKey` expression + `{ landOnFirst: true }` option (~5 lines, well under 400). No new folder split is required; keep `focusScrollKey` / `HunkFocusTarget` updates inside `src/features/review/diff-hunk-nav/navigation/`.

## Risks / Trade-offs

- **Existing tests asserting initial `index: null` or `scrollToIndex` call counts:** `useHunkNavigation.test.tsx`, `ReviewWorkspace.hunkNav.test.tsx`, `DiffPane.hunkNav.test.tsx`, and `contextExpand.ui.test.tsx` will need targeted updates to reflect `landOnFirst: true` (initial landing at index 0, first "Next difference" stepping to index 1, and one extra initial `scrollToIndex` call).
- **`Changes` mode initial landing:** In `Changes` mode, `rows[0]` may be a `ContextFoldRow` with hunk 0 at `rows[1]`. Centering `rows[1]` clamps `scrollTop` to `0` (visually unchanged) while still aligning "Next difference" to advance directly to hunk 2.
- **`Unified ↔ Split` switching:** Unmounts and remounts the diff body; because `hunkFocus` holds the active target, the newly mounted body centers on the current change instead of snapping to line 1.
