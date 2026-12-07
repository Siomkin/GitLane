# Design

## Context

See [proposal.md](proposal.md) for motivation and scope. GitLane's `BranchNavigator` (`src/components/navigation/branch-navigator/`) is a 560px two-pane dropdown (`152px` `CategorySidebar` + `408px` virtualized list at `392px` fixed height via `@tanstack/react-virtual`). Currently:

- `useNavigatorSections` resolves local branches (`byRecency`), remote branches (`byRecency`), tags (numeric-descending), worktrees, and stashes, filters them by case-insensitive substring on full ref names, and applies `orderWithPins` (HEAD first, then pinned refs, then unpinned refs with a `separatorAt` hairline index).
- `navItems.ts` flattens the active category into a single `NavListItem[]` sequence with exact pixel heights (`HEIGHTS`) for the virtualizer.
- `store/ui/navigator.ts` owns `navOpen` and persisted `pinnedNavRefsByRepo`.
- `src/lib/pathTree.ts` already establishes GitLane's single-child chain-collapse convention (`walkPathTree`), though it sorts leaves lexicographically by basename.

**Engine & IPC:** Frontend-only. No Rust, libgit2, git CLI, forge provider, Tauri plugin, or IPC changes are needed — all ref names already arrive in `useRepo().branches` and `useRepo().graph`. Checked `docs/tauri-plugin-decisions.md`: zero new native or JS dependencies.

## Goals / Non-Goals

**Goals:**
- Implement Variant A from the Doop design (`GitLane` → `#681 Branch & Tag Tree` → `Variant A — Search-Bar Toggle & Folder Tree`): inline compact icon-only `Tree | Flat` segmented toggle beside the search input, folder icons + rotating chevrons + subtle vertical indent guides + single-child chain collapse, with HEAD and pinned refs hoisted above the pin separator.
- Preserve `@tanstack/react-virtual` O(viewport) mount and keystroke performance even for repositories with thousands of refs.
- Preserve section-specific leaf ordering (`byRecency` for local/remote branches, numeric-descending for tags) inside every folder.
- Keep `store/ui/navigator.ts` and `store/ui.ts` defensive against corrupt persisted localStorage shapes.
- Keep every touched file well below the 400-line size ceiling (`bun run sizes`).

**Non-Goals:**
- Mutating `src/lib/pathTree.ts` to add generic sort callbacks for one caller (a focused `refTree.ts` inside `branch-navigator/` keeps `pathTree.ts` simple and avoids coupling file-tree semantics to ref recency ordering).
- Adding a separate store or services layer (the existing `navigator` slice in `useUi` owns navigator preferences).
- Rewriting `BranchRow` drag-and-drop or context menus (leaf rows simply receive display props while keeping `name` as the authoritative full ref name).

## Decisions

### 1. Dedicated pure `refTree.ts` inside `branch-navigator/` (over modifying `src/lib/pathTree.ts`)
- **Choice:** Create `src/components/navigation/branch-navigator/refTree.ts` with pure functions `buildRefTree` and `flattenRefTree` (no React, no Zustand).
- **Why:** `src/lib/pathTree.ts` hardcodes lexicographic `localeCompare` leaf sorting for file trees. Branch lists sort by tip commit recency (`byRecency`) and tags sort numeric-descending (`v1.10.0` above `v1.9.0`). Preserving incoming leaf order per folder while sorting sibling folders with `localeCompare(undefined, { numeric: true })` gives natural ordering (`release/v1.9` before `release/v1.10`, most-recent feature branches first inside `feature/`).
- **Chain collapsing:** Mirrors `walkPathTree` — when a folder has `0` direct leaves and exactly `1` child folder, collapse `a` → `b` into label `a/b` with persistence key `${rowKind}|a/b`. Defensive segment split ignores empty segments if any malformed name ever appeared.
- **Counts:** Each folder computes its recursive descendant leaf count (`count`) once during build so collapsed and expanded headers display accurate branch/tag counts without re-walking.

### 2. Hoisted HEAD & pinned refs split before tree construction
- **Choice:** In Tree mode, `navItems.ts` partitions each ref section (`locals`, `remotes`, `tags`) into:
  1. **Hoisted rows:** `item.current || item.pinned` — rendered flat at `depth: 0` above `NavItemKind.Separator` (when both hoisted and tree rows exist), displaying `prefix` dimmed (`feature/`) + `leaf` emphasized (`login`).
  2. **Tree rows:** remaining unpinned, non-current refs — built and flattened via `refTree.ts`.
- **Note on separator visibility:** In current flat mode, `orderWithPins` only inserts a separator when at least one non-current pinned row exists. In Tree mode, if `HEAD` is hoisted above folders (e.g., `feature/login` hoisted above `feature/` folder), drawing the hairline whenever hoisted rows precede any folder row (or keeping the exact `pinSeparator` rule whenever hoisted rows precede tree rows) creates clear visual separation between the pinned/current zone and the folder hierarchy (matching Variant A).
- **Why:** Guarantees the user never loses sight of `HEAD` or pinned branches when collapsing folders, and avoids duplicate entries or confusing pin-toggle jumps.
- **Alternative considered:** Rendering `HEAD` in-tree with a collapsed accent dot (Variant C) — rejected by user in favor of Variant A.

### 3. Virtualized flat item model (`NavItemKind.Group`)
- **Choice:** Add `NavItemKind.Group` to `navItems.ts` with a fixed height of `30px` (`h-[30px]`) and stable key `group:${rowKind}:${pathKey}`, and extend `NavItemKind.Ref` with optional `depth: number` (default `0`), `displayName?: string`, and `dimmedPrefix?: string`.
- **Why:** Keeps `@tanstack/react-virtual` flat and exact — zero nested DOM trees, zero scroll drift, and `SectionHeader` count filters out `Group` items just like `Separator`/`Unavailable`/`Notice` so section counts stay exact.
- **Indentation & guides:** Depth `d` indents by `d * 16px` (capped visually at a sensible max, e.g. depth 6, so deeply nested refs never collapse to 0px label width). Vertical 1px guide hairlines (`bg-black/5 dark:bg-white/5`) render at each ancestor column `0..d-1`.

### 4. Store & persistence shape (`src/store/ui/navigator.ts` + `src/store/ui.ts`)
- **Choice:** Extend `NavigatorSlice` in `src/store/ui/navigator.ts`:
  - `navViewMode: NavViewMode` (`"tree" | "flat"`, default `"tree"`), setter `setNavViewMode`.
  - `collapsedNavGroupsByRepo: Record<string, Record<string, true>>` (keyed by `repoPath` → `${rowKind}|${groupPath}` → `true`), toggle `toggleNavGroup(groupKey: string)`.
  - Both added to `persistedNavigator` alongside `pinnedNavRefsByRepo`.
  - Add pure sanitizers `sanitizeNavViewMode` and `sanitizeCollapsedNavGroups` called in `src/store/ui.ts` `merge` (matching `sanitizeLanguagePreference` and `sanitizeCollapsedRepoGroups`), so corrupt persisted state safely falls back to `"tree"` and `{}`.
- **Why store collapsed keys (default expanded) instead of expanded keys?**
  - Fresh repos open immediately readable without requiring clicks to expand top-level folders, while any folder the user explicitly collapses stays collapsed across sessions.
  - During active search (`filtering === true`), `flattenRefTree` ignores `collapsed` and expands every group containing a match, so `collapsedNavGroupsByRepo` is never mutated and clearing search restores exact saved state automatically.

### 5. Variant A UI layout & Settings sync
- **Navigator header (`BranchNavigator.tsx` + `ViewModeToggle.tsx`):** Place a compact `role="radiogroup"` icon-only `ViewModeToggle` (`Tree` / `Flat`, `h-9` outer container matching the search input height) immediately to the right of the search input inside the top header row (`flex items-center gap-2`). Reuse roving-tabindex / `focusRing` / dark-mode styling matching `SegmentedControl`.
- **Settings (`GeneralPanel.tsx`):** Add a `BRANCH & TAG NAVIGATOR` (`general.navigator.section`) block using existing `SectionLabel` and `SegmentedControl` (`Tree` / `Flat`) bound directly to `useUi((s) => s.navViewMode)` and `setNavViewMode`.
- **Match highlighting (`HighlightMatch.tsx`):** Pass `query` to both `TreeGroupRow` (highlighting matches in folder labels such as `feature` or `release/v1.2`) and `BranchRow` (highlighting matches in the displayed leaf name, or in dimmed prefix + leaf for hoisted rows).
- **Icons (`src/components/ui/icons.tsx`):** Reuse `ChevronRightIcon`, `FolderIcon`, `ListIcon`; add a single stroke icon `FolderTreeIcon` for the Tree mode toggle button.

### 6. Size-ceiling & modular decomposition plan
Current line counts of touched files:
- `src/components/navigation/branch-navigator/BranchNavigator.tsx`: 250 lines (adding ~25 lines → ~275, well under 400).
- `src/components/navigation/branch-navigator/navItems.ts`: 181 lines (tree logic lives in `refTree.ts`; `navItems.ts` grows by ~35 lines → ~216).
- `src/components/navigation/branch-navigator/rows/BranchRow.tsx`: 186 lines (adding depth/guide/dimmedPrefix props → ~225).
- `src/components/chrome/settings/GeneralPanel.tsx`: 219 lines (adding ~15 lines → ~234).
- `src/store/ui/navigator.ts`: 51 lines (grows to ~105).
- `src/store/ui.ts`: 359 lines (adds only 2 sanitizer imports/calls + 1 type re-export → ~364, staying safely under 400).
- New small modules: `refTree.ts` (~95 lines), `rows/TreeGroupRow.tsx` (~75 lines), `ViewModeToggle.tsx` (~65 lines).

## Risks / Trade-offs

- **Deeply nested slash paths (e.g. `a/b/c/d/e/f/branch`) narrowing label width in the 408px list pane** → Cap visual indentation at 6 levels (`Math.min(depth, 6) * 16px`) while keeping full-name tooltip (`useTruncatedTooltip(name)`) on hover.
- **Single-child chain key stability when a new sibling branch splits a collapsed chain** → If `release/v1.2` was collapsed and a new branch `release/v1.3/rc1` appears, the chain splits into `release` and `release/v1.2`; `release/v1.2` keeps its exact key (`local|release/v1.2`) and stays collapsed while the newly split parent `release` defaults to expanded — predictable and non-destructive.
- **Hover pin button alignment on indented `BranchRow`** → Currently the pin button is positioned at `left-2` directly over the leading glyph. When `BranchRow` is indented at `depth > 0`, the pin button MUST shift by the exact same indent offset (`left: 8 + indentPx`) so hovering swaps the leading glyph cleanly at every depth.
- **Search query spanning a `/` boundary (e.g. `feature/log`)** → Full-name filtering (`matches(item.name)`) already matches `feature/login`, and the `feature` group expands to show `login`; passing `query` to `HighlightMatch` highlights matching fragments inside the group or leaf when they occur within that segment (while full-path hoisted rows highlight across the full string).
- **Catalog parity (`chrome/localization`)** → Adding keys to both `en` and `zh-CN` catalogs in `navigation.json` and `settings.json` in the same change keeps i18n parity tests green.
