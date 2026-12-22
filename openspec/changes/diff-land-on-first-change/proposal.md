# Proposal

## Why

GitHub issue #793: Single-file diff views in `Full file` (`wholeFile`) mode always open at line 1 (`scrollTop = 0`). On a long file whose changes sit hundreds or thousands of lines down, the initial viewport is 100% unchanged context until the user manually scrolls or invokes "Next difference" (#753). Toggling `Changes ↔ Full file`, changing whitespace mode, or clicking "Show full diff" also clears `fileDiff` via `refetchOpenDiffs` and snaps the viewport back to line 1.

## What Changes

- **Frontend-only change** (`src/features/review/`, `src/features/history-inspect/`, `src/store/repoSelection/compare.ts`). No Rust, IPC, or Tauri plugin changes.
- Add an opt-in `{ landOnFirst?: boolean }` option to `useHunkNavigation` (`src/features/review/diff-hunk-nav/navigation/useHunkNavigation.ts`) that explicitly resets stored navigation state on `key` transitions (preventing `A → B → A` stale-index recovery), initializes stored state at `{ index: 0, requestId: <next> }` whenever `count > 0` (so the first `step()` gets a strictly greater `requestId` and never collides with the consumed landing key), and seeds `step()` from `0` so the first `Next difference` advances to `1`.
- Fix `focusScrollKey` (`src/features/review/diff-hunk-nav/navigation/hunkNavModel.ts`) so when a `requestId` is present, scroll-request deduplication is keyed on `(landingKey, requestId)` rather than volatile `lineIndex` — preventing background watcher reconciles (`reconcileFileDiff`) from yanking the viewport when an external edit shifts lines above the first change.
- Wire `ReviewWorkspace` (`UnifiedDiff` & `SplitDiff`) with a stable selection+mode `landingKey` (`repoPath`, `selectedFile.path`, `selectedFile.source`, active commit/range `surface`, `diffWholeFile`, `diffWhitespace`, `fileDiffFull`) and `landOnFirst: true`.
- Wire `DiffPane` (Compare & File History) with a `landingKey` prop (selection + `diffFull` passed from `CompareView` and `FileHistoryView`, composed inside `DiffPane` with `repoPath`, `diffWholeFile`, and `diffWhitespace`) and `landOnFirst: true`, and make `refreshCompare` (`src/store/repoSelection/compare.ts`) quietly refresh the still-selected file in place (preserving `diffFull` and keeping the mounted diff visible without flashing `diffLoading: true`) so background compare refreshes do not unmount `VirtualUnifiedDiffBody` or re-scroll, while the toolbar counter opens at `1 / N` instead of `– / N`.
- Wire `IncludeReview` (`src/features/review/include-diff/IncludeReview.tsx`) to key `nav` on `(repoPath, path, wholeFile, diffWhitespace)`, reset `nav` on `landingKey` change unless pre-seeded by `openFile` (preventing `A → B → A` sidebar stale-index recovery), normalize ordinary file entry (`onFile` / initial open / mode toggle) to `edge: "first"` with a monotonic `requestId`, preserve explicit `edge: "last"` only for backward difference navigation across files (`Alt+↑`), fall back to `diffNavigationTargets({ ...diff, wholeFile: showingWhole })` when `data.differences` is empty (whitespace-ignore modes and renamed/copied/truncated diffs), and avoid scroll jumps when toggling Include checkboxes or receiving background `changes` refreshes.
- Update existing hunk-navigation, Include-stepping, and context-expand tests and add coverage for Full file initial landing (Unified & Split), `A → B → A` navigation reset, landing-then-first-step `requestId` uniqueness, repo-tab `repoPath` switches, `DiffPane` landing & quiet `refreshCompare` (including after "Show full diff" and `loading: false → true → false`), `IncludeReview` `onFile` (`edge: "first"`), whitespace-ignore / empty-`differences` fallback, `A → B → A` sidebar switching, backward cross-file (`edge: "last"`), watcher-reconcile stability (including line-index shifts), and empty `navTargets`.

## Capabilities

### New Capabilities
<!-- None -->

### Modified Capabilities
- `review/diff`: Add requirement scenario under `Single-file diffs offer a persisted Changes / Full file toggle` specifying that opening a single-file text diff or changing its diff context/whitespace mode centers the first change, while background refreshes of the same selection keep the viewport in place.

## Non-goals

- Multi-file diff surfaces (`PrDiffList`, `StackedReview`, `MultiFileChangesReview`) — `PrDiffList` leaves `landOnFirst` off by default.
- Changing keyboard focus on diff open/switch — scrolling uses `virtualizer.scrollToIndex(..., { align: "center" })` only and must not steal focus from the file list, graph, or editor.
- Binary diffs, empty diffs, and rendered Markdown previews — no landing scroll when `navTargets` is empty or the code body is not rendered.
- Scroll-position persistence per file across file switches or app restarts.

## Security, Auth & IPC Risk

None. This change touches only client-side React diff navigation and virtualized scroll state. It adds no Tauri commands, touches no credentials/secrets, and alters no backend or forge behavior.

## Reference Patterns

- Reuse `#753`'s `diff-hunk-nav` (`useHunkNavigation`, `diffNavigationTargets`, `resolveFocusTarget`, `findUnifiedFocusRow`, `findSplitFocusRow`, `useVirtualScrollRequest`) rather than introducing a parallel scroll-to-first effect.
- Mirrors the conflict editor's initial scroll-to-first precedent (`InlineConflict` / `SplitConflict`, #33).

## Impact

- `src/features/review/diff-hunk-nav/navigation/useHunkNavigation.ts`
- `src/features/review/diff-hunk-nav/navigation/hunkNavModel.ts`
- `src/features/review/ReviewWorkspace.tsx`
- `src/features/review/include-diff/IncludeReview.tsx`
- `src/features/history-inspect/DiffPane.tsx`
- `src/features/history-inspect/CompareView.tsx`
- `src/features/history-inspect/file-history/FileHistoryView.tsx`
- `src/store/repoSelection/compare.ts`
- `openspec/specs/review/diff/spec.md` (via delta spec)
- Associated unit and UI tests under `src/features/review/`, `src/features/history-inspect/`, and `src/store/`
