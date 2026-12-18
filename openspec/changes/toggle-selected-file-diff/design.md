# Design

## Context

See `proposal.md` for motivation and scope (GitHub issue #762).

Today, every right-panel file list triggers an unconditional open on row click:
- `CommitInspector`, `MergedSelectionInspector`, and `RangeSelectionInspector` call `selectFileGuarded(path, "commit")`.
- `WorkingInspector` calls `guardDirtyFileView(() => { void selectFile(path, source); onOpenChanges(); })`.
- `FilesPanel` calls `requestOpenRepoFile(path, commitOid ?? undefined)`.

Clicking an already-open row therefore calls `fetchSelectedFileDiff` (or `openRepoFile`), which flips `diffLoading: true` (or `loading: true`) and re-fetches over IPC, producing a visible flash with no state change.

Two architectural constraints in GitLane shape the solution:
1. **Center-view priority machine (`src/store/centerView.ts`):** `deriveCenterView` resolves the active workspace in priority order (`conflict` > `pulls` > `inspect` > `stacked` > `file` > `changes`/`review` > `review-commit` > `history`). A committed file diff owns `"review-commit"` via `selectedFile.source === "commit"`; a working-tree single-file diff owns `"review"` via `leftTab === "changes" && !changesAll`; a standalone repository file owns `"file"` via `fileView && fileView.surface !== "diff"`.
2. **Working selection lifecycle (`WorkingInspector` + `returnToGraph`):** `WorkingInspector` runs `ensureWorkingFileSelection()` on mount so the Changes tab always has a file ready, and `returnToGraph()` deliberately preserves a working `selectedFile` in `useRepo` (pinned by `src/store/historyInspect.test.ts`). Consequently, `selectedFile` alone does **not** mean a working diff is open — only `centerView === "review"` does.

- **Engine / IPC:** None. Frontend-only (`src/`); no Rust, libgit2, git CLI, forge provider, or Tauri IPC changes. No new native/JS dependencies or Tauri plugins (`docs/tauri-plugin-decisions.md` unaffected). Graph layout remains untouched in Rust.
- **Zustand stores:** Uses existing `useRepo` and `useUi` via existing `useCenterView` (`src/hooks/useCenterView.ts`) and one-shot `getState()` reads inside `src/store/guardedExits.ts`. No new store, no `services/` layer, no new `useEffect`.

## Goals / Non-Goals

**Goals:**
- Keep visual active-row highlighting and click-to-toggle matching on a single pure source of truth in `src/store/centerView.ts` so they cannot drift apart.
- Keep all user-initiated exits routed through `src/store/guardedExits.ts` (`guardDirtyFileView` / `returnToGraphGuarded`) so dirty inline/file drafts and in-flight saves are always protected.
- Avoid growing files near the 400-line ceiling (`src/store/repoSelection/commits.ts` at 397 lines and `src/store/repoFilesActions.ts` at 388 lines remain untouched).

**Non-Goals:**
- Changing `returnToGraph()` to clear working `selectedFile`, or removing `ensureWorkingFileSelection()`.
- Changing how `selectFile` interacts with `stackedReview`, `compare`, or `fileHistory` overlays.
- Splitting existing inspector files into folder modules (each touched component stays well below 400 lines; see Size-Ceiling Plan below).

## Decisions

### 1. Pure active-path helpers in `src/store/centerView.ts`

Add three pure, framework-free functions alongside `deriveCenterView` in `src/store/centerView.ts`:
- `activeCommittedFilePath(view: CenterViewKey, selectedFile: Pick<SelectedFile, "path" | "source"> | null): string | null`
  - Returns `selectedFile.path` iff `view === "review-commit" && selectedFile?.source === "commit"`, else `null`.
- `activeWorkingFilePath(view: CenterViewKey, selectedFile: Pick<SelectedFile, "path" | "source"> | null, bucket?: "unstaged" | "staged"): string | null`
  - Returns `null` unless `view === "review" && selectedFile && selectedFile.source !== "commit"`.
  - When `bucket` is provided (Staging-area view), requires `selectedFile.source === bucket`; when omitted (Include view), matches any working `source` because Include view renders one unified HEAD-to-working-tree diff per path.
- `activeRepoFilePath(view: CenterViewKey, fileView: Pick<FileViewState, "path" | "oid"> | null, commitOid: string | null): string | null`
  - Returns `fileView.path` iff `view === "file" && !!fileView && (fileView.oid ?? null) === commitOid`, else `null`.

**Why here over inline component checks:**
- `CommitInspector`, `MergedSelectionInspector`, and `RangeSelectionInspector` share identical committed-file active/toggle logic; `WorkingInspector` needs bucket-aware vs Include-view logic; `FilesPanel` needs `surface !== "diff"` (via `view === "file"`) and `oid` matching.
- Centralizing in `centerView.ts` (currently 86 lines, pure, no Zustand imports) guarantees that what renders as highlighted (`activePath`) is identical to what toggles closed on click, and enables fast node-project unit tests in `src/store/centerView.test.ts`.
- **Alternative considered:** Checking `selectedFile?.path === path` inside `selectFile()` in `commits.ts`. Rejected because (a) `commits.ts` is at 397/400 lines, (b) programmatic callers of `selectFile` (tests, re-selection) expect selection rather than toggling, and (c) `selectFile` does not know whether the caller is Include view vs Staging-area view or whether the user clicked while on the graph (`centerView === "history"`).

### 2. Guarded toggle actions in `src/store/guardedExits.ts`

Add three guarded UI entry points in `src/store/guardedExits.ts` (currently 46 lines), reading live state via one-shot `useRepo.getState()` and `useUi.getState()`:
- `toggleCommitFileGuarded(path: string): Promise<void>`:
  - Computes live `view = deriveCenterView(centerViewInputOf(repo, ui))`.
  - If `activeCommittedFilePath(view, repo.selectedFile) === path`, runs `repo.guardDirtyFileView(() => useRepo.getState().clearSelectedFile())`.
  - Otherwise delegates to `selectFileGuarded(path, "commit")`.
- `toggleWorkingFileGuarded(path: string, source: "unstaged" | "staged", including: boolean, onOpenChanges: () => void): Promise<void>`:
  - Computes live `view`.
  - If `activeWorkingFilePath(view, repo.selectedFile, including ? undefined : source) === path`, delegates to `returnToGraphGuarded()`.
  - Otherwise runs `repo.guardDirtyFileView(() => { void useRepo.getState().selectFile(path, source); onOpenChanges(); })`.
- `toggleRepoFileGuarded(path: string, commitOid: string | null): Promise<void>`:
  - Computes live `view`.
  - If `activeRepoFilePath(view, repo.fileView, commitOid) === path`, runs `repo.guardDirtyFileView(() => useRepo.getState().closeRepoFile())`.
  - Otherwise delegates to `repo.requestOpenRepoFile(path, commitOid ?? undefined)`.

**Why this fits the architecture:**
- Obeys `STORE_DIRECTION` (`guardedExits.ts` already sits above `repo` and is imported only by UI layers) and avoids runtime import cycles (`bun run cycles`).
- All three close paths route through `guardDirtyFileView`, so dirty drafts prompt, declined confirms leave state untouched, and active saves show the `"Still saving…"` toast.
- `clearSelectedFile()` and `returnToGraph()` both increment `fileSelectionRequestId` and set `diffLoading: false`, and `closeRepoFile()` clears `fileView`, so toggling closed mid-load cleanly cancels in-flight IPC responses via their existing `fresh()` guards.
- Because `WorkingInspector` delegates opening/toggling to `toggleWorkingFileGuarded`, it no longer touches raw `selectFile`, tightening `src/store/guardedExits.test.ts`'s `ALLOWED` exemption list.

### 3. Focus, keyboard navigation, and accessibility

- **Focus retention:** `ChangedFileList` already focuses its container (`listRef.current.focus({ preventScroll: true })`) on `onMouseDown`, and `HistoryWorkspace` never steals focus on mount. Closing the diff therefore naturally keeps keyboard focus in the file list.
- **Arrow keys (`↑`/`↓`):** `ChangedFileList.onKeyDown` skips calling `onSelect` when `next === activePath`, so arrow keys at the top/bottom of a list (or in a 1-file list) never trigger toggle-close. When `activePath` is `null` (after toggle-closing), pressing `↓` selects the first file and `↑` selects the last file, opening its diff.
- **Semantic active attribute:** Add `aria-current={active || undefined}` to `src/features/changes/FileRow.tsx` (Path view) to match `TreeFileRow` (`treeRows.tsx`) and `repo-files/rows.tsx`.

### 4. Size-ceiling plan (`bun run sizes`)

| File | Current lines | Expected delta | Status |
| --- | ---: | ---: | --- |
| `src/store/centerView.ts` | 86 | +35 | Fine (≤200) |
| `src/store/guardedExits.ts` | 46 | +40 | Fine (≤200) |
| `src/features/changes/FileRow.tsx` | 135 | +1 | Fine (≤200) |
| `src/features/changes/merged-selection/MergedSelectionInspector.tsx` | 169 | +2 | Fine (≤200) |
| `src/features/changes/range-selection/RangeSelectionInspector.tsx` | 224 | +2 | Look band — minimal wiring only |
| `src/features/repo-files/FilesPanel.tsx` | 240 | +4 | Look band — minimal wiring only |
| `src/features/changes/CommitInspector.tsx` | 295 | +2 | Look band — minimal wiring only |
| `src/features/changes/WorkingInspector.tsx` | 341 | +2 | Look band — logic lives in store, no growth |
| `src/store/repoSelection/commits.ts` | 397 | 0 | Untouched |
| `src/store/repoFilesActions.ts` | 388 | 0 | Untouched |

No file crosses or approaches the 400-line ceiling; no folder-module split is needed.

## Risks / Trade-offs

- **Working file highlight on the graph (`leftTab === "history"`):** Previously, selecting the WIP node pre-highlighted the first working file in `WorkingInspector` because `ensureWorkingFileSelection()` ran on mount. Scoping `activeWorkingFilePath` to `centerView === "review"` removes that misleading highlight while on the graph. **Mitigation:** `ensureWorkingFileSelection()` and `returnToGraph()` still preserve `selectedFile` in `useRepo`, so opening the Changes tab from the toolbar or keyboard shortcut keeps its exact previous behavior.
- **Inline diff edit exit asymmetry (`Esc` vs click-toggle):** Pressing `Esc` in inline diff edit steps out to the read-only diff (`closeInlineDiffEdit`), whereas clicking the active file row in `WorkingInspector` exits the diff completely (`returnToGraphGuarded`) with dirty-draft confirmation. **Mitigation:** Matches the existing back-button (`onBack`) behavior in `ReviewWorkspace` and issue #762's expectation that clicking the active file exits the diff view while guarding unsaved edits.
- **Per-file coverage ratchet (`bun run coverage`):** Adding branches in `centerView.ts`, `guardedExits.ts`, and the inspectors could dip coverage if untested. **Mitigation:** Add focused unit tests in `centerView.test.ts` and `guardedExits.test.ts`, plus component render tests across the inspectors and `FilesPanel`, and verify with `bun run test:coverage && bun run coverage`.
