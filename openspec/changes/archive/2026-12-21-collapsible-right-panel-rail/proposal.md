# Proposal

## Why

When browsing wide multi-branch commit graphs or inspecting long commit subjects and columns, the docked right inspector panel consumes at least `280px` of horizontal space with no way to collapse it. Adding a collapsible right panel that folds into a `44px` slim utility rail lets users reclaim graph width while keeping high-signal status (uncommitted change count, active inspector mode, selected commit/selection diff stats, and compact identity) visible and one click away.

## What Changes

- **Non-distracting hover-reveal collapse control on the resizer seam:**
  - Add an optional domain-free `collapseAction` slot to `src/components/ui/Resizer.tsx` (used on the right-panel resizer in `src/App.tsx`), anchored at the top of the vertical seam (`top-3`, aligned with the `48px` header and clear of the centered vertical resize handle).
  - Completely invisible at rest (`opacity-0`), fades in only after a `150ms` hover delay on the resizer seam (so fast cursor crossings between graph and inspector never flicker it), hides immediately during resize drags, and remains keyboard-accessible (`focus-visible:opacity-100`).
  - Preserves the full narrow-width header budget established in `inspector-header-and-menu-polish` (`CommitCheckoutBar` stays at `@[368px]`).
- **Persisted collapse state:**
  - Add `rightPanelCollapsed: boolean` (default `false`), `setRightPanelCollapsed`, `toggleRightPanelCollapsed`, `RIGHT_RAIL_WIDTH = 44`, and `sanitizeRightPanelCollapsed` to `src/store/ui/panels.ts`, wired through `src/store/ui.ts` persistence and `merge()`.
- **Slim Utility Rail (`44px`, Variant A):**
  - When collapsed in `inspect` / `inspect-pinned` workspace layouts, replace the full `RightPanel` + interactive drag resizer with a non-interactive `6px` gutter and a `44px` vertical rounded card matching the app's panel chrome (`rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800`).
  - Top (`h-12` slot, same vertical anchor as the hover-reveal close pill): `PanelRightOpen` expand button.
  - Quick-jump icon buttons:
    - **Working Changes / WIP** button with an amber count badge when distinct uncommitted/conflicted paths exist in `useRepo((s) => s.changes)`; clicking invokes `selectWipGuarded()` (when in history), sets `rightTab("details")`, and expands the panel.
    - **Details** button (active highlight when `rightTab === "details"` and inspecting a commit, stash, range, or multi-commit selection) with a subtle neutral count badge for the active selection's changed-file count (`commitFiles.length` or `selectionDiff.files.length`); clicking expands to the `Details` tab.
    - **Files** button (active highlight when `rightTab === "files"`, no misleading commit-diff count badge since `FilesPanel` browses the full repository/commit tree); clicking expands directly to the `Files` tab.
  - Bottom readout: stacked `+add` / `-del` line stats (using `FileChange.add` / `del` / `binary` / `lineCountTruncated`, omitted when `0`/`0` or binary-only) and compact identity label (4-char short SHA for a commit, `S#n` for a stash, `2..` / `N×` for a range or multi-commit selection).
- **Layout grid integration:**
  - Update `shellLayoutColumns` in `src/app-shell/shellLayout.ts` so `inspect` and `inspect-pinned` layouts allocate `44px` when `rightPanelCollapsed` is true (clamping `leftTrack` against `44px` in `inspect-pinned`), restoring the user's saved `rightWidth` when expanded.

## Capabilities

### New Capabilities

_(None — extends `changes/inspector-panel`.)_

### Modified Capabilities

- `changes/inspector-panel`: Add hover-reveal seam collapse control, persisted collapsed state, and the `44px` slim utility rail with live WIP count, Details/Files jump targets, and compact commit/stash/selection diff summary.

## Non-goals

- Permanent collapse button inside the `RightPanel` header (avoids crowding `CommitCheckoutBar` at `280px` width).
- Zero-width edge-pill collapse (Variant C) or `58px` labeled strip (Variant B).
- Placing the collapse toggle in the top `ActionBar` (belongs on the panel edge / rail).
- Drag-to-collapse gesture on the resizer handle.
- Collapsing the left PR list or conflict resolution workspace.
- Changing any Rust backend code, libgit2 reads, git writes, or Tauri IPC commands.

## Impact

- **Jira key:** None.
- **Process touched:** Frontend only (`GitLane/src/`). No Rust, IPC, or Tauri plugin changes.
- **Secrets / auth / IPC risk:** None. All rail counts and diff stats derive from existing `useRepo` state (`changes`, `commitFiles`, `selectionDiff`, `selectedCommit`, `selectedCommits`, `wipSelected`, `graph`, `stashes`) and `useInspectorCommit()`.
- **Existing modules to follow:**
  - `src/store/ui/panels.ts` & `src/store/ui.ts` (persisted panel state + hydration sanitizers)
  - `src/app-shell/shellLayout.ts` (`shellLayoutColumns` grid track derivation)
  - `src/components/ui/Resizer.tsx` (domain-free vertical seam handle + optional hover-reveal collapse action)
  - `src/features/changes/RightPanel.tsx` & `src/features/changes/useInspectorCommit.ts` (inspector routing and commit/stash resolution)
  - `src/store/guardedExits.ts` (`selectWipGuarded` to protect unsaved inline diff/file drafts)
  - `src/App.tsx` (workspace grid rendering)
  - `src/lib/i18n/locales/{en,de,es,fr,ru,zh-CN}/changes.json` (localized labels & tooltips)
