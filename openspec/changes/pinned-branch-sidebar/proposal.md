# Proposal

## Why

GitLane's branch navigator currently opens as a fixed-height (`392px`) dropdown anchored to the right of the `Commits | PRs` toggle in `ActionBar`, and closes after every selection. Developers who frequently jump between feature branches, release branches, or hotfixes have to repeat "click trigger → search/scroll → pick → reopen" on every switch (GitHub issue #704). Supporting a full-height left overlay by default with one-click pinning into a persistent, resizable left sidebar removes that friction for heavy branch-switchers while keeping the default unpinned experience intact for everyone else.

- **Tracking:** GitHub issue #704 (no Jira key)
- **Process scope:** Frontend only (`src/` React + Zustand UI state + i18n); no Rust, Tauri IPC, or backend changes.
- **Spec delta path:** `openspec/specs/refs/navigator/`

## What Changes

- **Full-height left overlay (unpinned default):** Keep the existing `ActionBar` order (`Commits | PRs` first, followed by the branch trigger) unchanged. When unpinned and opened, render `BranchNavigator` along the left edge of the workspace at full workspace height floating over the commit graph (no graph reflow/squeeze), dismissing on Escape, outside press, or ref selection just like today.
- **One-click pin/unpin toggle:** Add a thumbtack pin button immediately to the left of the search input inside `BranchNavigator`. Clicking it pins the navigator permanently as a docked left sidebar in the workspace grid (and clicking again immediately unpins back to overlay behavior).
- **Persisted pin state & draggable width:** Persist `navPinned` (default `false`) and `navSidebarWidth` (user-resizable via the existing `Resizer` handle) in the Zustand UI store (`useUi`), with defensive sanitization on restore.
- **Pinned sidebar ergonomics:**
  - Keep full compatibility with Tree/Flat grouping (`#681`), search auto-expansion, hoisted `HEAD`/pinned refs, drag-and-drop branch operations, and row context menus.
  - Keep `BranchNavigator` open on ref selection while pinned (only transient overlays auto-close), and ensure `overlayOpenNavigator` returns `false` when pinned so app-wide keyboard shortcuts keep working.
  - Clicking the branch trigger or triggering `ShortcutId.OpenNavigator` while pinned focuses the sidebar's search input instead of opening a duplicate overlay.
  - Keep `pulls` and `conflict` layouts clean: the pinned branch sidebar docks in the `inspect` workspace arm (beside `CenterWorkspace` and `RightPanel`) and yields cleanly when `pulls` (`LeftPanel`) or `conflict` owns the shell.

## Non-goals

- Reordering or restyling `ActionBar` controls (`Commits | PRs` stays first on the far left, followed by the branch trigger as in the current app).
- Changing single-click vs. double-click checkout semantics on `BranchRow` (single-click still reveals the ref tip in the commit graph; checkout stays double-click / context menu).
- Adding a separate Settings panel toggle for pinning (the pin button inside the navigator itself is the single toggle; view mode Tree/Flat stays in Settings as already specified).
- Changing `LeftPanel` (PR list) docking or allowing both the PR list and branch sidebar to dock simultaneously in `pulls` mode.
- Any Rust backend, `git2`, CLI write, or Tauri IPC changes.

## Security / Secrets / IPC Risk

- **None.** No Tauri IPC commands, credentials, provider tokens, or secrets are touched. Only two non-sensitive UI view preferences (`navPinned: boolean` and `navSidebarWidth: number`) are persisted in the existing client-side UI store (`useUi`).

## Existing Patterns to Reuse

- **Navigator state & persistence:** `src/store/ui/navigator.ts` (`persistedNavigator`, `overlayOpenNavigator`, `sanitizeNavViewMode`)
- **Clamped resizable panel widths:** `src/store/ui/panels.ts` (`leftWidth`, `rightWidth`, `adjustLeftWidth`) and `src/components/ui/Resizer.tsx`
- **Shell grid derivation:** `src/app-shell/shellLayout.ts` (`deriveShellLayout`, `shellLayoutColumns`) and `src/App.tsx`
- **Docked left panel chrome:** `src/features/pull-requests/LeftPanel.tsx` (`rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800`)
- **Pin icons:** `PinIcon` and `PinFilledIcon` already defined in `src/components/ui/icons.tsx`

## Capabilities

### New Capabilities

<!-- None: extends the existing refs/navigator capability. -->

### Modified Capabilities

- `refs/navigator`: Extend the branch navigator specification with full-height left overlay presentation when unpinned, one-click pin/unpin toggling left of the search box, persistent docked left sidebar layout with draggable persisted width, and pinned-mode shortcut/selection behavior (keeping the existing `ActionBar` layout unchanged).

## Impact

- **UI components:** `ActionBar.tsx`, `BranchNavigator.tsx`, `CategorySidebar.tsx`, `useRowActions.ts`, `NavEmptyState.tsx`, `App.tsx`, `shellLayout.ts`
- **State:** `src/store/ui/navigator.ts`, `src/store/ui/panels.ts`, `src/store/ui.ts`
- **Shortcuts & i18n:** `src/components/chrome/useShortcuts.ts`, `src/lib/i18n/locales/{en,zh-CN,...}/navigation.json` and `chrome.json`
- **Tests:** `ActionBar.test.tsx`, `BranchNavigator.test.tsx`, `rows.test.tsx`, `shellLayout.test.ts`, `App.test.tsx`, `ui.test.ts`
