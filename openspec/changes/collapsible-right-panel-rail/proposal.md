# Proposal

## Why

When browsing wide multi-branch commit graphs or inspecting long commit subjects and columns, the docked right inspector panel consumes at least `280px` of horizontal space with no way to collapse it. Adding a collapsible right panel that folds into a `44px` slim utility rail lets users reclaim graph width while keeping high-signal status (uncommitted change count, selected commit short SHA, changed-file count, and diff line stats) visible and one click away.

> **Priority:** Backlog — intended to land after `inspector-header-and-menu-polish`.

## What Changes

- **Collapse / expand toggle in the right panel header:**
  - Add a subtle `PanelRightClose` icon button at the right edge of the `RightPanel` header (next to `Details | Files`), paired with a persisted `rightPanelCollapsed` boolean in `src/store/ui/panels.ts` and a keyboard shortcut (optional/registry-compatible).
- **Slim Utility Rail (`44px`, Variant A):**
  - When collapsed in `inspect` / `inspect-pinned` workspace layouts, replace the full `RightPanel` + drag resizer with a `44px` vertical rounded card matching the app's panel chrome (`bg-white dark:bg-neutral-800 border shadow-sm`).
  - Top: `PanelRightOpen` expand button.
  - Quick-jump icon buttons with live badges:
    - **Working Changes / WIP** button with an amber count badge when uncommitted changes exist; clicking expands the panel directly to Working Changes.
    - **Commit Details** button (active highlight when inspecting a commit); clicking expands to the Details tab.
    - **Files** button with a neutral badge showing the selected commit's changed-file count; clicking expands directly to the Files tab.
  - Bottom: stacked `+N` / `-M` diff stats and compact 4-character short SHA for the selected commit (when a commit is selected).
- **Layout grid integration:**
  - Update `shellLayoutColumns` in `src/app-shell/shellLayout.ts` so `inspect` and `inspect-pinned` layouts allocate `44px` (with no drag resizer track) when `rightPanelCollapsed` is true, restoring the user's saved `rightWidth` when expanded.

## Capabilities

### New Capabilities

_(None — extends `changes/inspector-panel` introduced in `inspector-header-and-menu-polish`.)_

### Modified Capabilities

- `changes/inspector-panel`: Add collapse/expand controls, persisted collapsed state, and the `44px` slim utility rail with live WIP count, Details/Files jump targets, and selected commit diff summary.

## Non-goals

- Zero-width edge-pill collapse (Variant C) or `58px` labeled strip (Variant B).
- Placing the collapse toggle in the top `ActionBar` (belongs in the panel header / rail).
- Collapsing the left PR list or conflict resolution workspace.
- Changing any Rust backend code, libgit2 reads, git writes, or Tauri IPC commands.

## Impact

- **Jira key:** None.
- **Process touched:** Frontend only (`GitLane/src/`). No Rust, IPC, or Tauri plugin changes.
- **Secrets / auth / IPC risk:** None. All rail counts and diff stats derive from existing `useRepo` state (`status`, `selectedCommit`, `commitFiles`).
- **Existing modules to follow:**
  - `src/store/ui/panels.ts` (persisted panel widths and layout preferences)
  - `src/app-shell/shellLayout.ts` (`shellLayoutColumns` grid track derivation)
  - `src/features/changes/RightPanel.tsx` (panel chrome and header)
  - `src/App.tsx` (workspace grid rendering)
