# Proposal

**Jira:** None (tracked via [GitHub #681](https://github.com/Siomkin/GitLane/issues/681)).
**Processes touched:** Frontend only (`src/store/ui/`, `src/components/navigation/branch-navigator/`, `src/components/chrome/settings/`, `src/components/ui/icons.tsx`, `src/lib/i18n/locales/`). No Rust, IPC, or Tauri plugin changes.
**Approved design reference:** Doop canvas `GitLane` → page `#681 Branch & Tag Tree` → **Variant A — Search-Bar Toggle & Folder Tree** (`https://doop.design/c/IUO-WF3NxK?page=IUO-WF3NxK:page1`).

## Why

Teams routinely organize Git branches and tags with `/` prefixes (such as `feature/login`, `feature/payment`, `release/v1.2/rc1`, `origin/feature/login`, `prod/2026-04`, and `test/2026-02`). Today GitLane's `BranchNavigator` renders local branches, remote branches, and tags only as flat lists, which become long and difficult to scan in active repositories.

## What Changes

- Add `/` hierarchical tree grouping to `BranchNavigator` for local branches, remote branches, and tags (in both the `All` overview and the dedicated `Branches`, `Remotes`, and `Tags` category tabs).
- Collapse single-child intermediate prefix chains (for example `release/v1.2`) into a single group row, render folder icons, rotating disclosure chevrons, subtle vertical indent guides, and leaf counts, and display leaf names relative to their parent group while keeping full-name tooltips, search matching, drag-and-drop, and context menus intact.
- Keep the checked-out (`HEAD`) branch and pinned refs hoisted above the existing pin hairline separator with dimmed full-path prefixes (`feature/`**`login`**) so they remain immediately reachable even when their prefix group is collapsed.
- Persist per-repository, section-scoped group collapse state in `useUi` (`store/ui/navigator.ts`) so collapsed/expanded folders survive closing the navigator, switching categories, and restarting GitLane.
- Auto-expand matching ancestor groups while a search filter is active (without mutating persisted collapse state) and highlight matched substrings in both group headers and leaf rows via `HighlightMatch`.
- Add a persisted global `Tree` / `Flat` view mode preference (`navViewMode`, defaulting to `"tree"`) exposed both as a compact icon-only segmented toggle next to the `BranchNavigator` search input (Variant A) and as a segmented control in `Settings → General`, kept in sync from a single store field.
- Add matching `en` and `zh-CN` translations for all new navigator and settings strings.

## Non-goals

- Grouping Worktrees or Stashes (those sections do not use `/` ref namespaces and stay flat).
- Changing Rust ref-listing commands, commit-graph ref badges, or branch/tag write operations.
- Bulk folder-level git actions (such as deleting or renaming every branch under a prefix folder).
- Adding drag-and-drop onto folder header rows (drag-and-drop remains on branch leaf rows).
- Adding a separate "Expand all / Collapse all" toolbar strip (Variant A keeps the header minimal with the inline Tree/Flat toggle; bulk expand/collapse can be layered on later if needed).

## Capabilities

### New Capabilities
- `refs/navigator`: Branch, remote, and tag `/` tree grouping in the ref navigator, per-repo persisted collapse state, search auto-expansion, and synchronized Tree/Flat view mode switching between the navigator header and `Settings → General`.

### Modified Capabilities
<!-- None: no existing main spec under openspec/specs/ owns the branch navigator or Settings → General preference rows; chrome/localization parity requirements already cover adding matching en and zh-CN keys. -->

## Impact

- **Store & persistence:** Extends `src/store/ui/navigator.ts` (copying the `pinnedNavRefsByRepo` per-repo persistence pattern) and adds defensive hydration sanitizers in `src/store/ui.ts` (`merge`).
- **Navigator UI:** Adds pure tree-building/flattening in `src/components/navigation/branch-navigator/refTree.ts` (following the single-child chain-collapse convention in `src/lib/pathTree.ts` and `src/features/repo-files/tree.ts`), `rows/TreeGroupRow.tsx`, and `ViewModeToggle.tsx`; updates `navItems.ts`, `rows/BranchRow.tsx`, and `BranchNavigator.tsx`.
- **Settings UI:** Adds a `Branch & tag grouping` (`Tree` / `Flat`) section to `src/components/chrome/settings/GeneralPanel.tsx` using the existing `SectionLabel` and `SegmentedControl` primitives.
- **Localization:** Updates `src/lib/i18n/locales/{en,zh-CN}/{navigation,settings}.json`.
- **Security / secrets / IPC risk:** None. Strictly frontend presentation and local UI preference persistence (`gitlane.ui`); touches no credentials, provider tokens, or Tauri IPC commands.
