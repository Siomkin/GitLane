# Tasks

## 1. UI Store & Persistence (`useUi`)

- [ ] 1.1 Add `navPinned` (default `false`), `navFocusSeq` (transient), `toggleNavPinned`, `setNavPinned`, `focusNavSearch`, and `sanitizeNavPinned` to `src/store/ui/navigator.ts`; include `navPinned` in `persistedNavigator` and update `overlayOpenNavigator` to return `s.navOpen && !s.navPinned`.
- [ ] 1.2 Add `navSidebarWidth` (default `300`, clamped `250..520`), `adjustNavSidebarWidth`, and `sanitizeNavSidebarWidth` to `src/store/ui/panels.ts` and include `navSidebarWidth` in `persistedPanelWidths`.
- [ ] 1.3 Wire `sanitizeNavPinned` and `sanitizeNavSidebarWidth` into persisted state hydration in `src/store/ui.ts` while keeping both preferences preserved across `onRepoSwitched`.

## 2. Shell Layout & Workspace Docking

- [ ] 2.1 Extend `src/app-shell/shellLayout.ts` (`deriveShellLayout` / `shellLayoutColumns`) to accept `navPinned` and `navSidebarWidth`, returning the 3-pane grid (`${navSidebarWidth}px 6px minmax(0,1fr) 6px clamp(280px, 34vw, ${rightWidth}px)`) in `inspect` mode while keeping `pulls` and `conflict` layouts unchanged.
- [ ] 2.2 Update `src/App.tsx` to render `<BranchSidebar />` + `<Resizer onResize={adjustNavSidebarWidth} />` on the left of `<CenterWorkspace />` when pinned in `inspect` layout, and mount `<BranchNavigatorOverlay />` inside the workspace positioned container so the unpinned overlay spans full workspace height over the commit graph without squeezing grid columns.

## 3. Branch Navigator Components & Top Action Bar

- [ ] 3.1 Extract `src/components/navigation/branch-navigator/NavigatorHeader.tsx` placing a compact borderless ghost thumbtack pin/unpin button (`26px × 26px`, `14px` `PinIcon` / `PinFilledIcon` from `src/components/ui/icons.tsx`, muted icon grey in both states with subtle hover wash, no border or accent/bright highlight, at `5px` left padding in compact docked mode) to the left of the search input, followed by `ViewModeToggle`, with focus-ring and dark/light styling.
- [ ] 3.2 Extend `src/components/navigation/branch-navigator/CategorySidebar.tsx` with a `compact?: boolean` prop (`37px` icon rail with `5px` horizontal padding and `26px × 26px` buttons with `14px` icons aligned directly under the header pin button, plus accessible label and name/count tooltip when docked width `< 440px`, full `152px` labeled rail when `>= 440px` or in overlay mode) and update `BranchNavigator.tsx` to accept `mode: "overlay" | "docked"`, use `flex-1 min-h-0` height instead of fixed `392px`, keep `autoFocus` overlay-only, and respond to `navFocusSeq` in docked mode.
- [ ] 3.3 Create `src/components/navigation/branch-navigator/BranchNavigatorOverlay.tsx` (full-height left overlay + `useDismiss` respecting `navOverlayBlocking` and ignoring clicks on the branch trigger) and `BranchSidebar.tsx` (docked `<aside>` matching `LeftPanel.tsx` chrome).
- [ ] 3.4 Update `src/components/chrome/action-bar/ActionBar.tsx` keeping the existing control order (`Commits | PRs` first, followed by the branch trigger) and button styling unchanged: remove the inline dropdown (now mounted as `BranchNavigatorOverlay` in `App.tsx`), add `data-nav-trigger` to the branch trigger button, and wire clicks (plus `ShortcutId.OpenNavigator` in `useShortcuts.ts`) to focus the docked sidebar search when pinned in `inspect` mode or toggle the overlay otherwise.

## 4. Localization

- [ ] 4.1 Add pin/unpin button labels and tooltips plus pinned branch-trigger tooltip strings to `src/lib/i18n/locales/en/navigation.json`, `src/lib/i18n/locales/en/chrome.json`, and all peer locale bundles (including `zh-CN`).

## 5. Tests

- [ ] 5.1 Update and add unit tests in `src/store/ui.test.ts` covering `navPinned` default (`false`), `toggleNavPinned` closing `navOpen`, `navSidebarWidth` clamping/persistence, `sanitizeNavPinned`/`sanitizeNavSidebarWidth` corrupt-value fallbacks, `overlayOpenNavigator` standing down when pinned, and persistence across `onRepoSwitched`.
- [ ] 5.2 Add unit tests for `shellLayout.ts` verifying 3-column grid tracks when `navPinned` is true in `inspect` mode and unchanged tracks in `pulls` and `conflict` modes.
- [ ] 5.3 Update `src/components/chrome/action-bar/ActionBar.test.tsx`, `src/components/navigation/branch-navigator/BranchNavigator.test.tsx`, `src/components/navigation/branch-navigator/rows.test.tsx`, `src/components/chrome/useShortcuts.test.tsx`, and `src/App.test.tsx` for full-height overlay dismissal, pin/unpin toggling, keeping the pinned sidebar open on ref selection, and focusing search on trigger/shortcut while pinned (while preserving existing `ActionBar` order).

## 6. Verification

- [ ] 6.1 Run `bun check` and verify zero TypeScript errors.
- [ ] 6.2 Run `bun run lint`, `bun run sizes`, and `bun run cycles` and verify all ratchets pass.
- [ ] 6.3 Run `bun run test` and verify all unit tests pass.
- [ ] 6.4 Run `bun run build` and verify the production frontend bundle builds cleanly.
