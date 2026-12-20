# Design

## Context

See `proposal.md` for motivation and scope. In the current frontend:

- `src/features/changes/WorkingInspector.tsx` (349 lines) renders `ChangesViewToggle` (`Staging area | Include`), a counts row with `FileViewToggle` (`Path | Tree`), optional `Conflicts`, and either `IncludeFileSection` or two hardcoded `<FileSection />` blocks (`Unstaged` then `Staged`).
- `src/features/changes/WorkingFileSection.tsx` (123 lines) renders a static `<span>` heading beside `Stage all` / `Unstage all` with no collapse control.
- `src/features/changes/includeList.ts` (55 lines) computes deduplicated `IncludeRow[]` with tri-state `checked` (`true | false | "mixed"`), `rollupState`, and `includeTarget`.
- `src/features/review/ReviewWorkspace.tsx` (332 lines) switches to `IncludeReview` only when `changesView === ChangesView.Include`, and already hosts slim `h-8` contextual sub-bars directly below `ReviewHeader` without affecting `ReviewHeader`'s narrow-width layout budget.
- `src/components/ui/popover.tsx` (135 lines) provides the canonical Base UI `Popover`, `PopoverTrigger`, and `PopoverContent` primitives.
- `src/lib/ui.ts` (121 lines) defines shared UI view enums (`FileListView`, `ChangesView`, `SelectionViewMode`) as `as const` objects so lower layers (`store/ui/`) never import from `features/`.
- `src/store/ui/appearance.ts` (135 lines) persists `fileListView` and `changesView` (note: `fileListView` is currently unsanitized in `persist.merge`, and `ChangedFileList.tsx:81` checks `view !== FileListView.Path`, which treats corrupt values as Tree). `src/store/ui/navigator.ts` (172 lines) establishes the sanitizer + global collapse map pattern (`collapsedNavSections`).

**Engine / IPC / Dependencies:**
- **Git engine:** None — purely frontend presentation and UI preference state. No `libgit2` reads, `git` CLI writes, or `forge::context()` changes.
- **IPC layers:** None — no Tauri commands or serde types are added or modified.
- **Graph layout:** Unaffected (stays in Rust `git/graph.rs`).
- **Native / JS dependencies:** None — checked against `docs/tauri-plugin-decisions.md`; reuses existing `@base-ui/react/popover` wrapper (`src/components/ui/popover.tsx`), `TriStateCheckbox`, `ChevronRightIcon`, `CheckIcon`, `focusRing`, and `cn()`.

## Goals / Non-Goals

**Goals:**
- Provide an inline Working Changes display options popover (`View: List | Tree`, `Sort By: Path | Name`, `Group By: Staged & Unstaged | Tracked & Untracked`, `Order`) using GitLane's compact segmented pill style for `View`, `Sort By`, and `Order` and checkmark rows for `Group By`.
- Keep both sides of partially staged files reachable in `Tracked & Untracked` grouping without violating `changes/commit`'s separate-diffs contract for Staging-area view.
- Persist every popover selection and section collapse state globally across repositories and app restarts with crash-safe hydration sanitizers (including existing `fileListView`).
- Keep `WorkingInspector.tsx` and `ReviewWorkspace.tsx` well under the 400-line ceiling by decomposing the popover, pure sort/partition helpers, and Tracked/Untracked section into cohesive sibling files.

**Non-Goals:**
- Do not duplicate file-list or navigator display-mode controls in **Settings → General** (the redundant branch-navigator `Tree | Flat` control is removed from `GeneralPanel.tsx` so view toggles stay inline in their respective surfaces).
- No new Zustand store or `services/` layer.
- No `persist` schema `version` bump (`version: 2` in `src/store/ui.ts` stays `2`; all fields have backward-compatible defaults sanitized in `merge`).
- No `Collapse all` / `Expand all` controls in the popover.

## Decisions

### 1. Shared enums in `src/lib/ui.ts` & persisted state in `useUi` (`src/store/ui/appearance.ts`)

Add five `as const` objects (plus derived union types) to `src/lib/ui.ts` beside `FileListView` and `ChangesView`:

```ts
export const FileListSort = {
  Path: "path",
  Name: "name",
} as const;
export type FileListSort = (typeof FileListSort)[keyof typeof FileListSort];

export const StagingGroupBy = {
  StagedUnstaged: "stagedUnstaged",
  TrackedUntracked: "trackedUntracked",
} as const;
export type StagingGroupBy = (typeof StagingGroupBy)[keyof typeof StagingGroupBy];

export const StagingOrder = {
  UnstagedFirst: "unstagedFirst",
  StagedFirst: "stagedFirst",
} as const;
export type StagingOrder = (typeof StagingOrder)[keyof typeof StagingOrder];

export const TrackedOrder = {
  TrackedFirst: "trackedFirst",
  UntrackedFirst: "untrackedFirst",
} as const;
export type TrackedOrder = (typeof TrackedOrder)[keyof typeof TrackedOrder];

export const StagingSection = {
  Unstaged: "unstaged",
  Staged: "staged",
  Tracked: "tracked",
  Untracked: "untracked",
} as const;
export type StagingSectionKey = (typeof StagingSection)[keyof typeof StagingSection];
```

Keep `FileListView.Path` (`"path"`) unchanged as the persisted wire value so existing users' saved `fileListView` keeps working with zero migration; only the popover display label renders `"List"` (via `changes.json`).

In `src/store/ui/appearance.ts`:
- Add `fileListSort` (default `FileListSort.Path`), `stagingGroupBy` (default `StagingGroupBy.StagedUnstaged`), `stagingOrder` (default `StagingOrder.UnstagedFirst`), `trackedOrder` (default `TrackedOrder.TrackedFirst`), and `collapsedStagingSections: Partial<Record<StagingSectionKey, true>>` (default `{}`).
- Add setters `setFileListSort`, `setStagingGroupBy`, `setStagingOrder`, `setTrackedOrder`, and `toggleStagingSection`.
- Add sanitizers `sanitizeFileListView` (`value === FileListView.Tree ? FileListView.Tree : FileListView.Path`), `sanitizeChangesView` (`value === ChangesView.Include ? ChangesView.Include : ChangesView.Staging`), `sanitizeFileListSort`, `sanitizeStagingGroupBy`, `sanitizeStagingOrder`, `sanitizeTrackedOrder`, and `sanitizeCollapsedStagingSections`, include the five new keys in `PERSISTED` (alongside existing `fileListView` and `changesView`), re-export all sanitizers from `src/store/ui/exports.ts`, and apply all seven in `useUi`'s `persist.merge` (`src/store/ui.ts`). None reset on `onRepoSwitched`.
- Also update `src/features/changes/file-list/ChangedFileList.tsx` (`const isTree = view === FileListView.Tree;`) so an unexpected non-`"tree"` value never renders as Tree.

- **Alternative considered:** Storing a single boolean `reverseOrder` instead of separate `stagingOrder` and `trackedOrder`. Rejected: keeping each grouping's order explicit prevents flipping `Staged & Unstaged` from unexpectedly reversing `Tracked & Untracked` when the user switches groupings, and keeps persisted JSON self-documenting.

### 2. Pure sort & Tracked/Untracked partition module (`src/features/changes/workingChangesModel.ts`)

Create a pure `.ts` module (no React, no Zustand) with focused unit tests (`workingChangesModel.test.ts`):
- `sortChangedFiles<T extends { path: string }>(files: readonly T[], sort: FileListSort): T[]`:
  - For `FileListSort.Path`: sort by `path` (ascending UTF-16 code unit order using `a.path < b.path ? -1 : a.path > b.path ? 1 : 0`, matching `deriveReviewRows`, returning a fresh array without mutating input).
  - For `FileListSort.Name`: extract file basename (`basename(path)` from `src/lib/paths.ts`), compare basenames case-insensitively (`aName.localeCompare(bName, undefined, { sensitivity: "base" })`), breaking ties with the same full-path comparator as Path.
- `splitTrackedUntracked(rows: readonly IncludeRow[]): { tracked: IncludeRow[]; untracked: IncludeRow[] }`:
  - A row is **Untracked** only when `row.file.status === "U" && row.checked === false`. All other rows are **Tracked**. A staged deletion plus a recreated untracked file yields a mixed row whose displayed file has status `U`. The staged change takes precedence so both diffs remain reachable from Tracked.
  - Once an untracked file is staged (`git add`), git reports it in `changes.staged` with status `"A"`, so it naturally moves to `Tracked` (matching git and Zed semantics).

### 3. Inline Display Options Popover (`src/features/changes/WorkingDisplayPopover.tsx`)

Build a dedicated component using `Popover`, `PopoverTrigger`, and `PopoverContent` from `src/components/ui/popover.tsx`:
- **Trigger:** Compact button on the right of the counts row displaying the active view label (`List` when `FileListView.Path`, `Tree` when `FileListView.Tree`) + `SlidersIcon` (new prop-only SVG icon added to `src/components/ui/icons.tsx`) on the right. Uses accent-tinted border/fill when open and subtle neutral border when closed, with `focusRing` and `dark:` variants.
- **Accessibility:** Give each set of options a localized `role="group"` label. Use native buttons with `aria-pressed` and visible `focusRing` for every option, including Group By checkmark rows. Keep exactly one selected option per group.
- **Inline display options popover across all changed-files inspectors:** `WorkingInspector`, `CommitInspector`, `MergedSelectionInspector`, and `RangeSelectionInspector` all use `WorkingDisplayPopover` (`View: List | Tree`, `Sort by: Path | Name`; Staging-only `Group by` and `Order` only when `showGrouping` is true), removing the superseded `FileViewToggle`. `StackedReview` keeps its backend/tree ordering.
  - **`VIEW`**: full-width compact segmented pill `[ List | Tree ]` (same dark/light pill treatment as `FileViewToggle`).
  - **`SORT BY`**: full-width compact segmented pill `[ Path | Name ]`, `disabled` + dimmed when `view === FileListView.Tree` (with tooltip/title explaining sort applies to List view).
  - When `showGrouping` is true (Staging-area view; hidden in Include view, `CommitInspector`, `MergedSelectionInspector`, and `RangeSelectionInspector`):
    - Divider + **`GROUP BY`**: two checkmark rows (`Staged & Unstaged` / `Tracked & Untracked`) using `CheckIcon`.
    - **`ORDER`**: full-width compact segmented pill (`[ Unstaged first | Staged first ]` when `StagedUnstaged`, `[ Tracked first | Untracked first ]` when `TrackedUntracked`).

### 4. Partial-stage diff switching in `Tracked & Untracked` grouping (`ReviewWorkspace.tsx` & `WorkingInspector.tsx`)

To preserve `changes/commit`'s separate-diffs contract for Staging-area view when a partially staged file is opened from the single-row `Tracked` section:
- **Opening & toggle-closing (`WorkingInspector.tsx`):** Treat `Tracked & Untracked` as a single-row list (`const singleRowMode = including || isTrackedGrouping;`). Rename the `including` parameter in `src/store/guardedExits.ts` to `singleRowMode` and document path-only matching for both single-row layouts. Pass `singleRowMode` into `toggleWorkingFileGuarded(path, source, singleRowMode, onOpenChanges)` and highlight `TrackedFileSection` rows via `activeWorkingFilePath(centerView, selectedFile)` (bucket-agnostic). Thus:
  - Clicking an inactive Tracked row opens its diff (`unstaged` when any unstaged change exists, else `staged`).
  - Clicking the active Tracked row again closes the diff back to the commit graph regardless of whether `Unstaged` or `Staged` is currently displayed.
- **Switching sides (`ReviewWorkspace.tsx`):** Subscribe narrowly to `stagingGroupBy`. Keep the early inline editor return free of the switcher. In the normal review branch, when `changesView !== ChangesView.Include && stagingGroupBy === StagingGroupBy.TrackedUntracked && !!unstagedEntry && !!stagedEntry && (selectedFile?.source === "unstaged" || selectedFile?.source === "staged")`, render a slim `h-8` sub-bar directly below `ReviewHeader` containing a compact **`Unstaged | Staged`** segmented toggle that invokes `selectFileGuarded(selectedFile.path, nextSource)`:
  - Keeps `ReviewHeader`'s narrow-width layout budget untouched.
  - Retain `selectFileGuarded` defensively. Test switcher absence while editing and draft protection through an existing editor exit.
  - Exposes full per-hunk and per-line Stage/Unstage actions on both sides separately.
  - Disappears automatically once only one side remains (with `ensureWorkingFileSelection` keeping the remaining side open).

- **Alternative considered:** Switching `ReviewWorkspace` to `IncludeReview` (combined HEAD-to-worktree diff) whenever `Tracked & Untracked` is active. Rejected: that would contradict `changes/commit`'s requirement that Staging-area view keeps HEAD→index and index→worktree diffs separate and would blur the distinction between the `Staging area` and `Include` view toggle.

### 5. Partition-first filtering & collapsible section headers (`WorkingFileSection.tsx`, `TrackedFileSection.tsx`, `WorkingInspector.tsx`)

Mirror `src/components/navigation/branch-navigator/rows/SectionHeader.tsx`:
- In **`WorkingFileSection.tsx`** (`Unstaged` and `Staged`):
  - Replace the static heading `<span>` with `<button type="button" aria-expanded={effectiveExpanded} aria-label={...} disabled={Boolean(forceExpanded)} onClick={onToggleCollapsed}>` containing a rotating `ChevronRightIcon` (`rotate-90` when expanded) and `{title} ({count})`.
  - Keep `Stage all` / `Unstage all` as an independent sibling button on the right.
  - Render the list/empty state only when `effectiveExpanded = Boolean(forceExpanded) || !collapsed` is true.
- In **`TrackedFileSection.tsx`** (`Tracked` and `Untracked`):
  - Cohesive sibling component rendering one collapsible `Tracked` or `Untracked` section with:
    - Left-side independent `TriStateCheckbox` (section roll-up using `rollupState` / `includeTarget`, hidden when `filtered` — i.e., `rows.length !== totalCount`).
    - Adjacent `<button type="button">` collapse toggle with `ChevronRightIcon` + `{title} ({filtered ? `${rows.length} / ${totalCount}` : totalCount})`, `aria-expanded={effectiveExpanded}`, disabled while `forceExpanded` is true.
    - Empty state distinguishing `totalCount > 0` (`fileList.noFilterMatch`) from `totalCount === 0` (`fileList.noFiles`).
    - Receive filtered, sorted `IncludeRow[]`, unfiltered `totalCount`, full `changes`, view, query, collapse props and the same selection, cursor, menu and callback props as `IncludeFileSection`. Pass `rowFiles(rows)` to `ChangedFileList` and retain `includeRowsByPath(rows)` for actions.
    - Pass bucket-independent `activeWorkingFilePath` and `workingFileCursorPath` as active and cursor paths. Set `menuActivePath` from the working file menu path regardless of side. Forward directory menus via `onDirContextMenu`. Use the row’s `source` for `onSelect` and `source === "staged"` for the file menu’s `discard.staged`.
    - Reuse Include’s row, directory and section checkbox logic. Limit targets to the filtered bucket, check both sides of each target against full `changes`, and block writes during unsaved inline edits. Hide section roll-ups for empty or narrowed buckets.
- Generalize `filterFilesByName<T extends { path: string }>(files: T[], query: string): T[]` in `file-list/useFileFilter.ts`. Preserve trimmed case-insensitive basename matching and return original row objects so source and checked state survive.
- In **`WorkingInspector.tsx`**:
  - Replace `<FileViewToggle>` with `<WorkingDisplayPopover>`.
  - Keep `Conflicts` read-only, non-collapsible, and fixed above both sections. Sort `fConflicted` in List view and pass `sort` to `IncludeFileSection`. Delegate Staging-area rendering to `StagingSections.tsx`.
- In **`StagingSections.tsx`** own section order, collapse state bindings and both rendering branches. Key siblings by stable section identity to preserve folder state on reorder.
  - For `Staged & Unstaged`: filter `changes.unstaged` and `changes.staged` independently, apply `sortChangedFiles` when `view === FileListView.Path`, and order `[Unstaged, Staged]` vs `[Staged, Unstaged]` by `stagingOrder`.
  - For `Tracked & Untracked`: **partition unfiltered rows first** via `splitTrackedUntracked(includeRows(changes))` to preserve true `totalCount` for `Tracked` and `Untracked`, then filter each bucket (`filterFilesByName`) and sort each bucket (`sortChangedFiles` when `view === FileListView.Path`) independently before rendering in `trackedOrder`.

### 6. Size-ceiling & folder-module plan

Every touched and new file stays under the 400-line ceiling (`bun run sizes`):
- `src/features/changes/WorkingInspector.tsx` targets ~320 lines after extracting the staging branches.
- `src/features/changes/StagingSections.tsx` targets ~150 lines for grouping, ordering and section rendering.
- `src/features/review/ReviewWorkspace.tsx`: 332 lines → ~355 lines (slim partial-stage `Unstaged | Staged` sub-bar stays well under 400).
- `src/features/changes/WorkingFileSection.tsx`: 123 lines → ~155 lines.
- `src/features/changes/IncludeFileSection.tsx`: 122 lines → ~130 lines.
- `src/features/changes/WorkingDisplayPopover.tsx`: new (~145 lines).
- `src/features/changes/TrackedFileSection.tsx`: new (~125 lines).
- `src/features/changes/workingChangesModel.ts`: new (~55 lines).
- `src/store/ui/appearance.ts`: 135 lines → ~225 lines.
- `src/store/ui.ts`: 361 lines → ~378 lines.
- `src/lib/ui.ts`: 121 lines → ~165 lines.

## Risks / Trade-offs

- **Existing tests asserting `getByText("Unstaged (2)")` and `FileViewToggle` in `WorkingInspector.test.tsx`:** Keeping `{title} ({count})` text inside the collapse button preserves heading queries. Tests in `WorkingInspector.test.tsx` that previously clicked the inline `Tree` button directly will be updated to open the display options popover (and new tests cover the popover trigger and options).
- **Staging an untracked file in `Tracked & Untracked` mode:** Once staged via checkbox, git moves the file from untracked (`"U"`) to staged added (`"A"`), so on watcher refresh it transitions from `Untracked` to `Tracked` (checked). This matches real git state and Zed's behavior.
- **Coverage ratchet (`bun run coverage`):** Every touched and new frontend file must meet or exceed per-file coverage thresholds; each task group lands focused unit tests covering all branches, sanitizers (including `sanitizeFileListView`), partial-stage diff switching, partition-first filtering, and disabled-during-filter / disabled-in-Tree states.
