# Design

## Context

See `proposal.md` for motivation and `specs/review/diff/spec.md` for behavioral requirements.

- **Engine / IPC / Store:** Frontend-only UI change. No Rust engine (`libgit2`, `git` CLI, or `forge::context()`), no IPC command changes, no new dependencies (`docs/tauri-plugin-decisions.md` unaffected), and no new Zustand store state. Width-tier measurement and overflow popover open state are ephemeral, local to the header component (matching `BranchSidebar.tsx` and `PrMoreMenu.tsx`).
- **Size-ceiling plan:** `src/features/review/ReviewHeader.tsx` is currently 176 lines. Adding responsive tier measurement and an overflow popover inline would push it past the 200-line review band. Extracting a small width-tier helper (`reviewHeaderLayout.ts` / `useReviewHeaderTier.ts`) and popover component (`ReviewHeaderOverflowMenu.tsx`) keeps every file cohesive and under ~160 lines.
- **Root-cause layout facts:**
  - `ReviewHeader.tsx` renders a `h-12` flex row whose right-hand control group (`ml-auto flex items-center gap-2`) lacks `shrink-0`, while `basename` lacks `min-w-0 truncate` and all segmented/action buttons (`h-6`/`h-7`) lack `whitespace-nowrap`.
  - In CJK locales, CSS allows line breaks between every character, collapsing each button's `min-content` width to ~1 ideograph while `DiffWhitespaceSelect` (`flex-none`) and `StatusPill` (`flex-none`) refuse to shrink — concentrating all compression onto the CJK buttons.
  - Under `inspect-pinned` (`src/app-shell/shellLayout.ts`), the center pane (`minmax(0,1fr)`) can be clamped down to ~300–600px on typical laptop screens, while the full `ReviewHeader` right control group needs ~550–600px (~670px+ for Markdown files).

## Goals / Non-Goals

**Goals:**
- Guarantee single-line, non-overlapping labels (`whitespace-nowrap shrink-0`) across `ReviewHeader`, `DiffContextToggle`, `FileEditControls`, and sibling headers (`InspectHeader`, `ChangesWorkspace`, `StackedReview`, `FileViewHeader`).
- Make `ReviewHeader`'s left file-identity group truncate cleanly (`min-w-0 flex-1` with truncating `basename` and hideable `dirname`).
- Degrade `ReviewHeader` across deterministic width tiers (`full` → `compact` → `overflow`) using `ResizeObserver` without layout flicker, keeping every diff control accessible and keyboard-dismissible (`useDismiss`).

**Non-Goals:**
- Changing `shellLayout.ts` grid tracks or pinned-sidebar auto-hide/overlay behavior (issue #735).
- Adding ResizeObserver overflow menus to sibling headers that only have 2–3 controls (`InspectHeader`, `StackedReview`, `FileViewHeader`); those only need `whitespace-nowrap` / `shrink-0` and filename truncation hygiene.

## Decisions

### 1. Width-tier measurement via `ResizeObserver` (mirroring `BranchSidebar.tsx`)
- **Choice:** Observe the header `<div ref={headerRef}>` with `ResizeObserver` and map rendered width + active control profile (standard text diff vs Markdown diff vs binary/inline-edit) to a typed `as const` tier union: `ReviewHeaderTier = "full" | "compact" | "overflow"`.
- **Thresholds (pure function in `reviewHeaderLayout.ts`):**
  - When `observedWidth === 0` (initial mount / happy-dom tests without `ResizeObserver` measurements), default to `"full"` so existing tests and SSR/first-paint behavior remain backwards-compatible.
  - For standard text diffs (`showLayoutToggle && !markdown`):
    - `width < 640` → `"overflow"`
    - `width < 820` → `"compact"`
    - otherwise → `"full"`
  - For Markdown diffs (`markdown && !editing`, which add the `Code | Preview` toggle):
    - `width < 760` → `"overflow"`
    - `width < 940` → `"compact"`
    - otherwise → `"full"`
  - For binary files, Markdown preview, or inline-edit mode (no layout toggles shown):
    - Never need `"overflow"` for view toggles; use `"compact"` when `width < 520` (hiding `dirname` / `Esc` hint and compacting icon-bearing buttons) and `"full"` otherwise.
- **Why not CSS `@container` alone?** CSS container queries can hide labels, but moving interactive controls (`DiffWhitespaceSelect`, `DiffContextToggle`, `Unified | Split`, `Code | Preview`) into a single `…` popover without duplicating mounted selects/radios in the DOM (and without breaking `getByRole` / keyboard focus) is much cleaner and more testable in React via a pure tier function + `ResizeObserver` — the exact pattern already tested in `BranchNavigator.test.tsx`.

### 2. Progressive degradation per tier
- **`"full"`:** Current layout with `whitespace-nowrap shrink-0` on every control and `min-w-0 flex-1` truncation on the left file-identity cluster.
- **`"compact"`:**
  - Hide `dirname` and `<ShortcutHint keys={["Esc"]} />`.
  - Switch `Edit` and `Graph` buttons to icon-only (`aria-label` + `title` preserved so screen readers and hover tooltips keep the full label, including shortcut info on `Graph`).
  - Keep `DiffWhitespaceSelect`, `DiffContextToggle`, `Unified | Split`, and `Code | Preview` inline with `whitespace-nowrap`.
- **`"overflow"`:**
  - Keep `compact` rules for `dirname`, `Esc`, `Edit`, and `Graph` (and hide `StatusPill` if needed only at extreme narrowness, or keep `StatusPill` + `ChangeCounts` `shrink-0` while `basename` truncates).
  - Replace the inline secondary view controls (`DiffWhitespaceSelect`, `DiffContextToggle`, `Unified | Split`, and Markdown `Code | Preview` when present) with a single `…` trigger button (`ReviewHeaderOverflowMenu`, `h-7 w-7`, `aria-haspopup="dialog"`, `aria-expanded={open}`, `title`/`aria-label` from `review.json`).
  - Inside the popover (`gp-pop`, `useDismiss(open, close, ref)`, matching `PrMoreMenu.tsx` and `AppearanceMenu.tsx`), render the same controls vertically stacked with clear section labels so changing any setting updates the store immediately and `Escape` closes the popover in capture phase before `useWorkspaceEscape` navigates back to the graph.
  - Inline-edit controls (`FileEditControls`: `Revert`, `Save`, `Done`) stay directly in the header with `whitespace-nowrap shrink-0` so saving/reverting is never buried inside a menu.

### 3. Sibling header hygiene
- Add `whitespace-nowrap` (and `shrink-0` where missing) to:
  - `DiffContextToggle.tsx` (`segmentButton`, wrapper `shrink-0`)
  - `FileViewHeader.tsx` (`segBtn`, `FileEditControls` buttons, `Edit` button)
  - `InspectHeader.tsx` (back button, `subButton`, wrapper `shrink-0`)
  - `ChangesWorkspace.tsx` (right control group `shrink-0`, `stageAll`/`unstageAll`/`graph` buttons `whitespace-nowrap`, hide `tickToStage` hint on narrow widths via `hidden xl:inline` or `truncate`)
  - `StackedReview.tsx` (`aiActions` and `graph` buttons `whitespace-nowrap`)

## Risks / Trade-offs

- **Threshold tuning across locales** → CJK labels are wider per semantic unit than English; choosing slightly generous thresholds (`820`/`640` standard, `940`/`760` Markdown) plus `whitespace-nowrap` guarantees zero wrapping even for German/Russian/Chinese labels. Because the thresholds live in one pure constant table in `reviewHeaderLayout.ts`, adjustments are trivial and unit-tested.
- **Happy-dom test compatibility** → Existing tests in `ReviewWorkspace.test.tsx` and `DiffWhitespaceSelect.test.tsx` render `ReviewHeader` without layout dimensions (`getBoundingClientRect().width === 0`). Defaulting `observedWidth === 0` to `"full"` ensures zero regressions in existing tests while new tests explicitly drive `MockResizeObserver` across all three tiers (matching `BranchNavigator.test.tsx`).
- **Popover clipping inside `overflow-hidden` containers** → `ReviewWorkspace` wraps its root `<main>` in `overflow-hidden`. Because `ReviewHeader` sits at the top of `<main>` and the popover opens downward (`top-[calc(100%+6px)] right-0 z-50`), it stays inside `<main>`'s bounds as long as `<main>` is taller than ~260px; we will verify z-index above the diff body.
