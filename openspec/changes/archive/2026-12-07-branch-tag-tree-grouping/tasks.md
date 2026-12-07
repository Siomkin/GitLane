# Tasks

## 1. UI Store & Persistence

- [x] 1.1 Add `NavViewMode` (`"tree" | "flat"`), `navViewMode` (default `"tree"`), `setNavViewMode`, `collapsedNavGroupsByRepo`, `toggleNavGroup`, `sanitizeNavViewMode`, and `sanitizeCollapsedNavGroups` to `src/store/ui/navigator.ts`, and include both fields in `persistedNavigator`
- [x] 1.2 Re-export `NavViewMode` and `sanitizeNavViewMode` from `src/store/ui.ts` and sanitize `navViewMode` and `collapsedNavGroupsByRepo` inside `useUi`'s `persist.merge`

## 2. Pure Tree Model & Virtualized List Items

- [x] 2.1 Create `src/components/navigation/branch-navigator/refTree.ts` with pure `buildRefTree`, `flattenRefTree`, and `splitRefPrefix` helpers (splitting on `/`, collapsing single-child intermediate folder chains, sorting sibling folders with `numeric: true`, preserving incoming leaf order, computing recursive leaf counts, and force-expanding matching groups when `filtering` is true)
- [x] 2.2 Extend `src/components/navigation/branch-navigator/navItems.ts` with `NavItemKind.Group` (`30px` height, `group:${rowKind}:${pathKey}` key), tree-mode partitioning of hoisted (`current || pinned`) vs. unpinned refs above `NavItemKind.Separator`, leaf display metadata (`depth`, `displayName`, `dimmedPrefix`), and excluding `Group` items from `SectionHeader` counts

## 3. Navigator & Settings UI (Variant A)

- [x] 3.1 Add `FolderTreeIcon` stroke glyph to `src/components/ui/icons.tsx` matching `IconBase`
- [x] 3.2 Create `src/components/navigation/branch-navigator/rows/TreeGroupRow.tsx` (rotating `ChevronRightIcon`, `FolderIcon`, `HighlightMatch`-enabled label, leaf count, depth indentation capped at 6 levels with subtle vertical indent guides, `aria-expanded`, keyboard activation, dark/light styling) and export it from `rows/index.ts`
- [x] 3.3 Create `src/components/navigation/branch-navigator/ViewModeToggle.tsx` (compact icon-only `role="radiogroup"` toggle for Tree / Flat modes with roving arrow-key navigation, tooltips, and `focusRing`)
- [x] 3.4 Update `src/components/navigation/branch-navigator/rows/BranchRow.tsx` to accept optional `depth`, `displayName`, and `dimmedPrefix` props, render vertical indent guides at `depth > 0`, shift the hover pin button by the indent offset, and render dimmed prefix + emphasized leaf for hoisted slashed refs while preserving full `name` for tooltips, aria labels, drag-and-drop, pinning, and context menus
- [x] 3.5 Wire `navViewMode`, `setNavViewMode`, `collapsedNavGroupsByRepo`, `toggleNavGroup`, `ViewModeToggle` beside the search input, and `TreeGroupRow` rendering into `src/components/navigation/branch-navigator/BranchNavigator.tsx`
- [x] 3.6 Add the `Branch & tag grouping` (`Tree` / `Flat`) `SegmentedControl` section to `src/components/chrome/settings/GeneralPanel.tsx` bound to `useUi().navViewMode` / `setNavViewMode`

## 4. Localization (`en` & `zh-CN`)

- [x] 4.1 Add navigator view-mode and tree-group accessibility labels to `src/lib/i18n/locales/en/navigation.json` and `src/lib/i18n/locales/zh-CN/navigation.json`
- [x] 4.2 Add `general.navigator` section labels (`Tree` / `Flat`) to `src/lib/i18n/locales/en/settings.json` and `src/lib/i18n/locales/zh-CN/settings.json`

## 5. Tests

- [x] 5.1 Add unit tests in `src/components/navigation/branch-navigator/refTree.test.ts` covering `/` grouping, single-child chain collapsing, folder numeric sorting, leaf recency/tag order preservation, collapse state filtering, and search auto-expansion without mutating collapsed keys
- [x] 5.2 Update `src/components/navigation/branch-navigator/navItems.test.ts` to cover Tree vs. Flat modes, hoisted HEAD/pinned separation, section counts excluding group rows, and Worktrees/Stashes staying flat
- [x] 5.3 Update `src/components/navigation/branch-navigator/rows.test.tsx` and `src/components/navigation/branch-navigator/BranchNavigator.test.tsx` for `TreeGroupRow` expand/collapse persistence, indented `BranchRow` full-name actions/context menu/pin alignment, search auto-expand + restore on clear, and the inline `ViewModeToggle`
- [x] 5.4 Update `src/components/chrome/settings/GeneralPanel.test.tsx` and UI store persistence tests for `navViewMode` / `collapsedNavGroupsByRepo` sync and corrupt-storage sanitization

## 6. Verification

- [x] 6.1 Run `bun check`
- [x] 6.2 Run `bun run lint`
- [x] 6.3 Run `bun run test`
- [x] 6.4 Run `bun run build`
- [x] 6.5 Run `bun run sizes` and `bun run cycles`
