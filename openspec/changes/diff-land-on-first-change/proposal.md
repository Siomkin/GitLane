# Proposal

## Why

GitHub issue #793: Single-file diff views in `Full file` (`wholeFile`) mode always open at line 1 (`scrollTop = 0`). On a long file whose changes sit hundreds or thousands of lines down, the initial viewport is 100% unchanged context until the user manually scrolls or invokes "Next difference" (#753). Toggling `Changes ↔ Full file`, changing whitespace mode, or clicking "Show full diff" also clears `fileDiff` via `refetchOpenDiffs` and snaps the viewport back to line 1.

## What Changes

- **Frontend-only change** (`src/features/review/`, `src/features/history-inspect/`). No Rust, IPC, or Tauri plugin changes.
- Add an opt-in `{ landOnFirst?: boolean }` option to `useHunkNavigation` (`src/features/review/diff-hunk-nav/navigation/useHunkNavigation.ts`) so single-file diff views initialize at `{ index: 0, requestId: 1 }` whenever the selection/mode `landingKey` changes and at least one navigation target exists.
- Fix `focusScrollKey` (`src/features/review/diff-hunk-nav/navigation/hunkNavModel.ts`) so when a `requestId` is present, scroll-request deduplication is keyed on `(landingKey, requestId)` rather than volatile `lineIndex` — preventing background watcher reconciles (`reconcileFileDiff`) from yanking the viewport when an external edit shifts lines above the first change.
- Wire `ReviewWorkspace` (`UnifiedDiff` & `SplitDiff`) with a stable selection+mode `landingKey` (`selectedFile.path`, `selectedFile.source`, active commit/range route, `diffWholeFile`, `diffWhitespace`, `fileDiffFull`) and `landOnFirst: true`.
- Wire `DiffPane` (Compare & File History) with a stable `landingKey` prop passed from `CompareView` and `FileHistoryView` and `landOnFirst: true`, so working-tree compare refreshes do not re-scroll and the toolbar counter opens at `1 / N` instead of `– / N`.
- Wire `IncludeReview` (`src/features/review/include-diff/IncludeReview.tsx`) to default its `nav` state to `edge: "first"` keyed on `(path, wholeFile, diffWhitespace)` with a `requestId` — preserving explicit `edge: "last"` when entering from an adjacent file via `Alt+↑`, and avoiding scroll jumps when toggling Include checkboxes or receiving background `changes` refreshes.
- Update existing hunk-navigation and context-expand tests and add coverage for Full file initial landing (Unified & Split), `DiffPane` landing, `IncludeReview` landing & cross-file `edge: "last"`, watcher-reconcile stability (including line-index shifts), and empty `navTargets`.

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
- `openspec/specs/review/diff/spec.md` (via delta spec)
- Associated unit and UI tests under `src/features/review/` and `src/features/history-inspect/`
