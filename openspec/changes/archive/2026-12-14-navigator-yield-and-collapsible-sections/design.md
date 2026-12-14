# Design

## Context

See `proposal.md` for motivation and scope. Currently:
- `src/app-shell/shellLayout.ts` derives the workspace grid arm from `deriveShellLayout({ view, navPinned })`, returning `"inspect-pinned"` for every center view other than `"conflict"` and `"pulls"`.
- `src/components/chrome/action-bar/ActionBar.tsx` (`sidebarDocked`) and `src/components/chrome/useShortcuts.ts` (`ShortcutId.OpenNavigator`) duplicate that condition inline as `navPinned && !showPulls && !inConflict` / `state.navPinned && view !== "pulls" && view !== "conflict"`.
- `src/App.tsx` already mounts `<BranchNavigatorOverlay />` whenever `layout !== "inspect-pinned"` and clears any stale `navOpen` via `useEffect` when `layout === "inspect-pinned"`, while keeping `<CenterWorkspace key="center-workspace" />` mounted across `inspect` ↔ `inspect-pinned` transitions.
- `src/store/ui/navigator.ts` persists `navPinned`, `navViewMode`, `pinnedNavRefsByRepo`, and `collapsedNavGroupsByRepo` (per-repo `/` prefix folders).
- `src/components/navigation/branch-navigator/navItems.ts` flattens sections for `@tanstack/react-virtual` and emits non-interactive `SectionHeader` rows (`h-7`, `28px`) in `NavCategory.All`, unconditionally followed by all `group.rows`.

## Goals / Non-Goals

**Goals:**
- Yield the docked branch sidebar on every non-history center view (`view !== "history"`) while keeping `navPinned` intact and making the floating `BranchNavigatorOverlay` accessible on demand.
- Keep shell layout, `ActionBar` trigger behavior, and `ShortcutId.OpenNavigator` bound to one pure docking predicate so they cannot drift.
- Make top-level `All`-view section headers (`Branches`, `Remotes`, `Worktrees`, `Tags`, `Stashes`) collapsible with globally persisted fold state, keyboard accessibility, and non-destructive search auto-expansion.

**Non-Goals:**
- No Rust, `libgit2`, `git` CLI, forge, or Tauri IPC changes.
- No new Tauri plugins or JS/Rust dependencies (verified against `docs/tauri-plugin-decisions.md`).
- No graph layout changes (graph layout remains in Rust; only the shell CSS grid arm changes).
- No changes to diff toolbar layout, per-repo `/` folder collapse, or dedicated category tabs.

## Engine & Store Ownership

- **Backend / IPC engine:** None (frontend-only change).
- **Zustand store:** `useUi` (`src/store/ui.ts` composing `src/store/ui/navigator.ts`). No new store or folder-module split is needed.
  - Add `NavSectionKey` union (`"branches" | "remotes" | "worktrees" | "tags" | "stashes"`).
  - Add `collapsedNavSections: Partial<Record<NavSectionKey, true>>` (default `{}`, global, persisted), `toggleNavSection: (section: NavSectionKey) => void`, and `sanitizeCollapsedNavSections(value: unknown)` in `src/store/ui/navigator.ts`.
  - Include `"collapsedNavSections"` in `persistedNavigator`, hydrate through `sanitizeCollapsedNavSections` in `src/store/ui.ts` `merge`, and keep it out of `RepoSwitchReset` so section fold state survives repo switches.

## Decisions

### 1. Single docking predicate in `src/store/centerView.ts`

- **Decision:** Add `export function isNavSidebarDocked(view: CenterViewKey, navPinned: boolean): boolean` returning `navPinned && view === "history"` in `src/store/centerView.ts`.
  - `deriveShellLayout` in `src/app-shell/shellLayout.ts` calls `isNavSidebarDocked(input.view, input.navPinned === true)` to choose `"inspect-pinned"` vs `"inspect"`.
  - `useShortcuts.ts` replaces `state.navPinned && view !== "pulls" && view !== "conflict"` with `isNavSidebarDocked(view, state.navPinned)`.
  - `ActionBar.tsx` derives `centerView` via a narrow `useRepo` selector over `centerViewInputOf` (the same pattern as `src/app-shell/useCenterView.ts`) and computes `const sidebarDocked = isNavSidebarDocked(centerView, navPinned)`.
- **Why:** `src/store/centerView.ts` sits in the `store` layer, which both `components/chrome` and `app-shell` are allowed to import (`lib` < `store` < `hooks` < `components`/`features` < `app-shell`). Putting the predicate here prevents `oxlint` boundary violations and guarantees all three call sites agree on every `CenterViewKey` (including future ones).
- **Alternatives considered:**
  - *Yielding only on diff/review views (`changes`, `review`, `review-commit`, `stacked`, `inspect`) while staying docked on `file`:* Rejected because the repository file viewer also benefits from full horizontal width on 12–13" screens, and "docked on history graph, yields elsewhere" is a simpler, more predictable mental model.
  - *Converting the docked sidebar into an always-visible floating overlay on diff views:* Rejected because an auto-opened floating panel covers the left 300–520px of the diff (line numbers, gutter, or left split pane) until dismissed. Yielding + on-demand overlay via trigger/shortcut gives unobstructed diffs immediately while keeping one-click access.

### 2. Global section collapse state & virtualized list integration

- **Decision:** Model top-level section keys explicitly via `NavSectionKey` (`"branches" | "remotes" | "worktrees" | "tags" | "stashes"`).
  - In `navItems.ts`: extend `BuildNavItemsOptions` with `collapsedSections?: Readonly<Partial<Record<NavSectionKey, true>>>` (default `{}`). Extend `NavItemKind.Header` with `section: NavSectionKey` and `expanded: boolean`.
  - When `category === NavCategory.All`, compute `expanded = sections.filtering || !collapsedSections[group.section]`. Always emit the `Header` item (with its full `group.count`), and emit `...group.rows` only when `expanded` is `true`.
  - In `BranchNavigator.tsx`: read `collapsedNavSections` and `toggleNavSection` from `useUi`, pass `collapsedSections` into `buildNavItems`, and pass `expanded` + `onToggle` to `SectionHeader`. Guard `onToggle` with `if (!filtering) toggleNavSection(item.section)` so clicks during active search never mutate persisted fold state (matching `TreeGroupRow`).
- **Why:** Reuses the exact virtualization coordinate space (`HEIGHTS[NavItemKind.Header] = 28`) and search auto-expand semantics already proven for `TreeGroupRow` / `collapsedNavGroupsByRepo`. Global persistence matches the user expectation that collapsing noisy sections like `Tags` or `Remotes` carries across repos.
- **Alternatives considered:**
  - *Per-repo persistence (`collapsedNavSectionsByRepo`):* Rejected — unlike repo-specific branch prefix names (`feature/`, `release/`), the five top-level sections are identical in every repository, so global persistence avoids repeating the same fold in every repo.
  - *Folding sections into `collapsedNavGroupsByRepo` with synthetic keys:* Rejected — mixes global vs. per-repo scopes and couples top-level section keys to `/` prefix group keys.

### 3. Accessible `SectionHeader` without nested buttons

- **Decision:** Render `SectionHeader` as a flex row (`h-7`) containing:
  1. A `<button type="button" aria-expanded={expanded} aria-label={...} onClick={onToggle}>` spanning the chevron (`ChevronRightIcon`, rotating `90deg` when `expanded`), uppercase section label, and item count (`min-w-0 flex-1`, with `focusRing` and subtle hover styling).
  2. A sibling `<span className="ml-auto flex items-center">{action}</span>` for right-aligned controls such as `Worktrees`'s "Remove detached (N)" button.
- **Accessibility & i18n:** Reuse existing localized `navigator.treeGroup.expandAriaLabel` / `navigator.treeGroup.collapseAriaLabel` (`"Expand {{label}} ({{count}})"` / `"Collapse {{label}} ({{count}})"`), which already exist across all six locales (`de`, `en`, `es`, `fr`, `ru`, `zh-CN`).
- **Why:** Keeping the toggle `<button>` and `action` as siblings avoids invalid nested `<button>` HTML and ensures clicking "Remove detached" never accidentally toggles the `Worktrees` section.

### 4. Size-Ceiling & Modularity Plan

All touched files remain comfortably below the 400-line ceiling (`bun run sizes` ratchet):
- `src/store/centerView.ts`: 79 → ~85 lines
- `src/app-shell/shellLayout.ts`: 60 → ~62 lines
- `src/components/chrome/action-bar/ActionBar.tsx`: 255 → ~260 lines
- `src/components/chrome/useShortcuts.ts`: 300 → ~300 lines
- `src/store/ui/navigator.ts`: 128 → ~165 lines
- `src/store/ui.ts`: 353 → ~356 lines
- `src/components/navigation/branch-navigator/navItems.ts`: 308 → ~325 lines
- `src/components/navigation/branch-navigator/rows/SectionHeader.tsx`: 28 → ~55 lines
- `src/components/navigation/branch-navigator/BranchNavigator.tsx`: 296 → ~308 lines

## Risks / Trade-offs

- **Existing tests asserting `inspect-pinned` on non-history views:** `src/app-shell/shellLayout.test.ts`, `src/App.test.tsx`, `src/components/chrome/action-bar/ActionBar.test.tsx`, and `src/components/chrome/useShortcuts.test.tsx` have assertions written for the previous `pulls`/`conflict`-only yielding rule → **Mitigation:** Update those assertions explicitly to verify `history`-only docking and add coverage for yielded diff/review views (`changes`, `review`, `review-commit`, `stacked`, `inspect`, `file`).
- **Virtualizer key stability for `Header`:** `navItemKey` currently keys `Header` by `item.label` (localized string). Switching to `item.section` (`NavSectionKey`) is strictly more stable across locale switches → **Mitigation:** Key `Header` by `${item.kind}:${item.section}` in `navItemKey`.
- **Stale `navOpen` when navigating from a yielded view back to `history`:** Opening the floating overlay while in `changes`/`review` sets `navOpen: true`; returning to `history` transitions `layout` to `"inspect-pinned"` → **Mitigation:** `App.tsx` already has `useEffect(() => { if (layout === "inspect-pinned" && navOpen) closeNav(); }, [layout, navOpen, closeNav])`, so the overlay closes automatically without duplicating sidebars. Add an explicit test in `App.test.tsx` covering `changes` → open overlay → return to `history`.
