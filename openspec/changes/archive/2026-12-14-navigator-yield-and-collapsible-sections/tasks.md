# Tasks

## 1. Pinned Sidebar Yielding on Non-History Views

- [x] 1.1 Add `isNavSidebarDocked(view: CenterViewKey, navPinned: boolean): boolean` (`navPinned && view === "history"`) to `src/store/centerView.ts` and update `deriveShellLayout` in `src/app-shell/shellLayout.ts` to use it; update `src/app-shell/shellLayout.test.ts` to verify `"inspect-pinned"` is returned only for `"history"` and `"inspect"` for `"changes"`, `"review"`, `"review-commit"`, `"stacked"`, `"inspect"`, and `"file"`, then run `bunx vitest run src/app-shell/shellLayout.test.ts`.
- [x] 1.2 Update `ActionBar.tsx` and `useShortcuts.ts` to derive `sidebarDocked` via `isNavSidebarDocked` from `src/store/centerView.ts` instead of checking `!showPulls && !inConflict`; update and extend `src/components/chrome/action-bar/ActionBar.test.tsx`, `src/components/chrome/useShortcuts.test.tsx`, and `src/App.test.tsx` (covering yielded diff/review views opening `BranchNavigatorOverlay` on trigger/shortcut and auto-closing the overlay when returning to `history`), then run `bunx vitest run src/components/chrome/action-bar/ActionBar.test.tsx src/components/chrome/useShortcuts.test.tsx src/App.test.tsx`.

## 2. Global Section Collapse State in `useUi`

- [x] 2.1 Add `NavSectionKey`, `collapsedNavSections`, `toggleNavSection`, and `sanitizeCollapsedNavSections` to `src/store/ui/navigator.ts`, include `"collapsedNavSections"` in `persistedNavigator`, and wire `sanitizeCollapsedNavSections` into `merge` in `src/store/ui.ts` (re-exporting the type/sanitizer from `src/store/ui.ts`); add unit tests in `src/store/ui/navigator.test.ts` and `src/store/ui.test.ts` covering defaults, toggle, persistence across repo switches, and corrupt payload sanitization, then run `bunx vitest run src/store/ui/navigator.test.ts src/store/ui.test.ts`.

## 3. Collapsible Section Headers in Branch Navigator

- [x] 3.1 Update `src/components/navigation/branch-navigator/navItems.ts` to tag `NavItemKind.Header` with `section: NavSectionKey` and `expanded: boolean`, key headers by `${item.kind}:${item.section}`, accept `collapsedSections` in `BuildNavItemsOptions`, omit `group.rows` when collapsed and not filtering, and force-expand during active search; update `src/components/navigation/branch-navigator/navItems.test.ts` (if present, or add coverage in `BranchNavigator.test.tsx`) to verify collapsed sections hide all rows while preserving `count` and unaffected dedicated category tabs.
- [x] 3.2 Update `src/components/navigation/branch-navigator/rows/SectionHeader.tsx` with a sibling toggle `<button type="button" aria-expanded={expanded}>` (chevron + uppercase label + count, dark-mode + `focusRing`, reusing localized `navigator.treeGroup.expandAriaLabel` / `collapseAriaLabel`) keeping `action` outside the toggle button, and wire `collapsedNavSections` / `toggleNavSection` (guarded by `if (!filtering)`) in `src/components/navigation/branch-navigator/BranchNavigator.tsx`; add unit tests in `src/components/navigation/branch-navigator/BranchNavigator.test.tsx` covering click/keyboard collapse, preserved count, independent "Remove detached" action, search temporary expand + restore on clear, and dedicated category tab independence, then run `bunx vitest run src/components/navigation/branch-navigator/`.

## 4. Verification & Definition of Done

- [x] 4.1 Run frontend typecheck, lint, full unit test suite, size-ceiling ratchet, cycle check, and production build inside `GitLane/`: `bun check`, `bun run lint`, `bun run test`, `bun run sizes`, `bun run cycles`, and `bun run build`, confirming all pass with zero warnings or errors.
