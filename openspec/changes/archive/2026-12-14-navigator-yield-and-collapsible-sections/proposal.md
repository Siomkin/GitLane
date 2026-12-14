# Proposal

- **Tracking:** GitHub issue #735 (no Jira key)
- **Process touched:** Frontend only (`src/` — React layout, branch navigator components, and Zustand `useUi` store). No Rust backend, Tauri plugin, or IPC changes.
- **Spec delta:** `openspec/specs/refs/navigator/spec.md`

## Why

With the pinned branch sidebar landed, opening a non-history workspace (Changes, single-file or stacked diff review, commit compare / file history, or the repository file viewer) keeps the docked left sidebar beside the center pane and right inspector. On 12–13" viewports (1280–1440px), the two sidebars consume ~700px and squeeze the diff view. At the same time, top-level sections in the navigator's `All` view (`Branches`, `Remotes`, `Worktrees`, `Tags`, `Stashes`) cannot be collapsed, so repositories with many flat tags (e.g. semver releases without `/`) force long scrolling before reaching other sections.

## What Changes

- **Pinned sidebar yields on all non-history views:** Restrict the docked `"inspect-pinned"` shell layout arm to `view === "history"`. Entering any non-history workspace (`changes`, `review`, `review-commit`, `stacked`, `inspect`, `file`, as well as existing `pulls` and `conflict`) yields the docked sidebar without clearing `navPinned`, immediately restoring the docked sidebar when returning to the commit graph.
- **On-demand floating overlay while yielded:** Unify the "is sidebar currently docked?" check in `ActionBar` and `useShortcuts` around `deriveShellLayout` so clicking the branch trigger or pressing the Open Navigator shortcut raises the floating `BranchNavigatorOverlay` while in any yielded view, and focuses the docked search input only when the sidebar is actually docked on `history`.
- **Collapsible top-level sections in the `All` view:** Make `SectionHeader` rows (`Branches`, `Remotes`, `Worktrees`, `Tags`, `Stashes`) interactive expand/collapse toggles (expanded by default) with chevron indicators and `aria-expanded` semantics, keeping right-aligned header actions (e.g. "Remove detached") independent of the toggle button.
- **Global persisted section collapse state + search auto-expand:** Persist collapsed top-level sections globally across repositories and restarts in `useUi` (`collapsedNavSections`), with safe hydration sanitization. While a search query is active, temporarily expand matching sections without mutating persisted fold state, restoring saved fold state when search is cleared.

## Capabilities

### New Capabilities

<!-- None -->

### Modified Capabilities

- `refs/navigator`: Extend pinned-sidebar yielding from `pulls`/`conflict` to all non-history center views (with on-demand floating overlay access while yielded), and add collapsible top-level section headers in the `All` view with globally persisted collapse state and search auto-expansion.

## Non-goals

- No changes to the diff toolbar layout itself (tracked separately in `fix-diff-toolbar-narrow-layout`).
- No always-open floating sidebar pinned on top of diff views (yielding + on-demand overlay avoids obscuring diff gutters/left split panes).
- No changes to per-repo `/` prefix-folder collapse (`collapsedNavGroupsByRepo`), Tree/Flat mode, ref pinning, or category rail isolation tabs.
- No Rust, `libgit2`, `git` CLI, Tauri plugin, or IPC changes.

## Impact

- **Patterns to reuse:** Follow the existing `deriveShellLayout` yielding pattern in `src/app-shell/shellLayout.ts` (already used for `pulls`/`conflict` and `BranchNavigatorOverlay` mounting in `src/App.tsx`), and mirror the `collapsedNavGroupsByRepo` + `TreeGroupRow` + search auto-expand pattern in `src/store/ui/navigator.ts`, `src/components/navigation/branch-navigator/navItems.ts`, and `src/components/navigation/branch-navigator/BranchNavigator.tsx`.
- **Affected files:** `src/app-shell/shellLayout.ts`, `src/components/chrome/action-bar/ActionBar.tsx`, `src/components/chrome/useShortcuts.ts`, `src/store/ui/navigator.ts`, `src/store/ui.ts`, `src/components/navigation/branch-navigator/navItems.ts`, `src/components/navigation/branch-navigator/rows/SectionHeader.tsx`, `src/components/navigation/branch-navigator/BranchNavigator.tsx`, `src/lib/i18n/locales/*/navigation.json`, and matching unit tests.
- **Secrets / auth / IPC risk:** None. Strictly frontend layout and non-sensitive UI preferences; no credentials, tokens, or IPC commands are added or modified.
