# Proposal

## Metadata

- **Jira:** None (tracked in GitHub issue #734; companion sidebar-coordination issue is #735)
- **Process:** Frontend only (`src/` React/TypeScript, Tailwind CSS, i18n strings, Vitest tests). No Rust or IPC changes.
- **Spec delta:** `openspec/specs/review/diff/spec.md` (`review/diff`)
- **Secrets / Auth / IPC risk:** None. Purely client-side header layout and overflow menu; no IPC commands, credentials, provider tokens, or auth flows are touched.

## Why

In the single-file diff view (`ReviewHeader`), opening a diff while the left branch sidebar is pinned (or in a narrow window) squeezes the header width below the ~750–900px needed by the filename and right-hand toolbar controls. Because the toolbar buttons have fixed heights (`h-6`/`h-7`) without `whitespace-nowrap`, the right control group lacks `shrink-0`, and `basename` does not truncate, flexbox compresses the buttons — especially in CJK locales where CSS allows line breaks between every character — causing labels like `"更改"`, `"完整文件"`, `"统一"`, `"并排"`, `"编辑"`, and `"提交图"` to wrap into two overlapping vertical lines and become illegible.

## What Changes

- **Prevent toolbar label wrapping and overflow collision:** Add `whitespace-nowrap` and non-shrinking guards (`shrink-0`) to all diff-header buttons/segmented toggles (`ReviewHeader`, `DiffContextToggle`, `FileEditControls`) and sibling review/inspect headers (`InspectHeader`, `ChangesWorkspace`, `StackedReview`, `FileViewHeader`). Make the left file-identity cluster in `ReviewHeader` truncate gracefully (`min-w-0` + `truncate` on `basename` and `dirname`).
- **Progressive narrow-width degradation for `ReviewHeader`:** Measure the header's rendered width with `ResizeObserver` (following the existing `BranchSidebar.tsx` / `BranchNavigator.tsx` width-tier pattern) and degrade controls cleanly across three tiers instead of squeezing or clipping:
  1. **Full (default):** All controls shown with full labels and the `Esc` shortcut hint.
  2. **Compact:** Hide secondary metadata/hints (`dirname`, `Esc` shortcut hint) and switch icon-bearing action buttons (`Edit`, `Graph`) to icon-only with full `title` and `aria-label`.
  3. **Overflow:** Collapse secondary diff-view controls (`DiffWhitespaceSelect`, `DiffContextToggle`, `Unified | Split`, and Markdown `Code | Preview` when applicable) into a `…` overflow popover menu (following the existing `PrMoreMenu.tsx` + `useDismiss` pattern) while keeping primary actions (`Edit`, `Graph`, and inline-edit `Revert` / `Save` / `Done`) directly reachable and readable.
- **i18n:** Add overflow-menu trigger/section labels in `review.json` across locales.

## Non-goals

- Changing the shell grid's pinned-sidebar width, auto-hide, overlay behavior, or collapsible sidebar groups (tracked separately in issue #735).
- Redesigning the diff body, split/unified renderers, or top application chrome/tab bar.
- Introducing new third-party UI or popover libraries.

## Capabilities

### New Capabilities

(None)

### Modified Capabilities

- `review/diff`: Add requirements for non-wrapping diff toolbar controls, graceful filename truncation, and progressive narrow-width degradation (compact icon-only actions and `…` overflow menu) so all diff controls remain legible and usable at narrow pane widths in both Latin and CJK locales.

## Impact

- **Primary components:** `src/features/review/ReviewHeader.tsx`, `src/features/review/DiffContextToggle.tsx`, plus a focused new helper/subcomponent for width-tier measurement and the diff-header overflow popover under `src/features/review/`.
- **Sibling headers (nowrap/shrink hygiene):** `src/features/history-inspect/InspectHeader.tsx`, `src/features/changes/changes-workspace/ChangesWorkspace.tsx`, `src/features/review/StackedReview.tsx`, `src/features/repo-files/file-workspace/FileViewHeader.tsx`.
- **i18n & tests:** `src/lib/i18n/locales/*/review.json` and Vitest tests covering narrow-width tiers, CJK/long-label nowrap invariants, and overflow-menu interactions.
