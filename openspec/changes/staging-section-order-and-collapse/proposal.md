# Proposal

- **Tracking:** GitHub issue #785 (no Jira key)
- **Process touched:** Frontend only (`src/` — `src/lib/ui.ts`, Zustand `useUi` store, `src/components/ui/icons.tsx`, Working Changes inspector components, `ReviewWorkspace` partial-stage diff switcher, pure sort/group helpers, and i18n locale files). No Settings panel, Rust backend, Tauri plugin, or IPC changes.
- **Spec delta:** `openspec/specs/changes/file-list/spec.md`

## Why

In the Working Changes inspector's Staging-area view, the **Unstaged** section always renders above **Staged**, neither section can be collapsed, and users cannot group by **Tracked / Untracked** or sort flat file lists by **Name**. When a repository has many unstaged or untracked files, users must scroll far down to reach their staged files before committing. Keeping **Staged & Unstaged** (`Unstaged first`) and **List** (`Path` sort) as defaults preserves familiar behavior for existing users, while adding a compact inline display options popover and collapsible section headers gives immediate, persistent control right where staging happens—without cluttering **Settings → General**.

Issue #785 asks for staged-first ordering and collapsible sections. This change intentionally includes grouping, sorting, the display popover, and partial-stage diff switching so users can organize large change sets and review both sides of a file from one row.

## What Changes

- **Inline Display Options Popover in `WorkingInspector`:** Keep the `Staging area | Include` toggle inline, and replace the counts-row `Path | Tree` pill with a single compact trigger button showing the active layout label (`List` or `Tree`) with a sliders icon on the right. Opening the popover exposes:
  - **View** (segmented pill): `List` (default; renamed from `Path` in this popover to avoid clashing with `Sort By: Path`) | `Tree`
  - **Sort By** (segmented pill, active in `List` view only — disabled in `Tree` view): `Path` (default) | `Name`
  - **Group By** (checkmark rows, in Staging-area view): `Staged & Unstaged` (default) | `Tracked & Untracked`
  - **Order** (segmented pill, in Staging-area view; labels adapt to active grouping): `Unstaged first` (default) | `Staged first` for `Staged & Unstaged`; `Tracked first` (default) | `Untracked first` for `Tracked & Untracked`
- **Tracked & Untracked grouping + partial-stage diff access:** When `Tracked & Untracked` is selected in Staging-area view, partition unfiltered rows into two collapsible sections (**Tracked** for tracked/staged paths, **Untracked** for `"U"` paths without a staged change) before filtering and sorting so section totals stay accurate, listing each changed path once with tri-state include checkboxes and a per-section roll-up checkbox (reusing GitLane's `includeList.ts` model). A staged deletion with an untracked recreation stays in Tracked. Both sections retain keyboard navigation, context menus, and write guards. Outside inline editing, when a partially staged file is opened from `Tracked & Untracked` in Staging-area view, `ReviewWorkspace` displays a compact `Unstaged | Staged` sub-bar toggle so both separate diffs remain accessible (honouring `changes/commit`'s separate-diffs contract), while clicking the active Tracked row again closes the diff cleanly regardless of which side is open.
- **Collapsible section headers + filter auto-expand:** Make every Staging-area section header (`Unstaged`, `Staged`, `Tracked`, `Untracked`) an interactive expand/collapse toggle (expanded by default) with a rotating `ChevronRightIcon` and `aria-expanded` semantics, keeping `Stage all` / `Unstage all` and section checkboxes as independent sibling controls. While the Working Changes file filter is active, temporarily expand all sections without mutating saved collapse state, restoring saved fold state when the filter clears.
- **Global persistence & full hydration sanitization:** Persist `fileListSort`, `stagingGroupBy`, `stagingOrder`, `trackedOrder`, and `collapsedStagingSections` globally across repositories and app restarts in `useUi` (`appearance.ts`), alongside existing `fileListView` and `changesView`, and add hydration sanitizers for all seven preferences (including `sanitizeFileListView` and `sanitizeChangesView` so corrupt persisted values degrade safely to `List` and `Staging`).
- **Localization:** Add translations for the popover controls, section headings (`Tracked`, `Untracked`), partial-stage diff switcher labels, and section collapse/expand aria labels across all six locale bundles (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`).

## Capabilities

### New Capabilities

<!-- None -->

### Modified Capabilities

- `changes/file-list`: Add an inline Working Changes display options popover (`View: List/Tree`, `Sort By: Path/Name` in List view, `Group By: Staged & Unstaged / Tracked & Untracked`, and `Order` per grouping) with global persistence and hydration sanitization, partial-stage diff side switching in `Tracked & Untracked` grouping, and collapsible Working Changes section headers with persisted fold state and temporary expansion while filtering.

## Non-goals

- Do not duplicate these controls in **Settings → General** (`GeneralPanel.tsx` stays untouched).
- Do not include `Collapse all` / `Expand all` actions in the popover.
- Do not change default grouping (`Staged & Unstaged`), default section order (`Unstaged first`), default view (`List`), or default sort (`Path`).
- Do not make the **Conflicts** section collapsible — unresolved conflicts are mandatory git state that must stay visible above the file sections.
- Do not change file ordering inside multi-file Review All (`ChangesWorkspace`), `CommitInspector`, or `MergedSelectionInspector`.
- No Rust, `libgit2`, `git` CLI, Tauri plugin, or IPC changes.

## Impact

- **Patterns to reuse:**
  - Base UI popover primitive: `Popover`, `PopoverTrigger`, `PopoverContent` in `src/components/ui/popover.tsx`.
  - Compact segmented pill styling: `FileViewToggle` (`src/features/changes/file-list/FileViewToggle.tsx`).
  - Persisted view enums + global collapse map + hydration sanitizers: `NavViewMode` & `collapsedNavSections` in `src/store/ui/navigator.ts` and `fileListView` / `changesView` in `src/store/ui/appearance.ts`.
  - Collapsible section header with independent sibling control: `SectionHeader` (`src/components/navigation/branch-navigator/rows/SectionHeader.tsx`).
  - Tri-state include row/folder rollup model: `includeRows`, `includeRowsByPath`, `rollupState`, `includeTarget` in `src/features/changes/includeList.ts`.
  - Contextual `h-8` sub-bar below `ReviewHeader` in `src/features/review/ReviewWorkspace.tsx`.
- **Affected files:** `src/lib/ui.ts`, `src/store/ui/appearance.ts`, `src/store/ui/exports.ts`, `src/store/ui.ts`, `src/components/ui/icons.tsx`, `src/features/changes/file-list/ChangedFileList.tsx`, `src/features/changes/workingChangesModel.ts`, `src/features/changes/WorkingDisplayPopover.tsx`, `src/features/changes/WorkingFileSection.tsx`, `src/features/changes/StagingSections.tsx`, `src/features/changes/file-list/useFileFilter.ts`, `src/store/guardedExits.ts`, `src/features/changes/TrackedFileSection.tsx`, `src/features/changes/WorkingInspector.tsx`, `src/features/changes/IncludeFileSection.tsx`, `src/features/review/ReviewWorkspace.tsx`, `src/lib/i18n/locales/{en,de,es,fr,ru,zh-CN}/{changes,review}.json`, and co-located unit tests.
- **Secrets / auth / IPC risk:** None. Strictly frontend layout and non-sensitive UI view preferences; no credentials, tokens, or IPC commands are added or modified.
