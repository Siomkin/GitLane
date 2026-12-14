# Design

## Context

See `proposal.md` for motivation and `specs/review/diff/spec.md` for behavioral requirements.

- **Engine / IPC / Store:** Frontend-only UI change. No Rust engine (`libgit2`, `git` CLI, or `forge::context()`), no IPC command changes, no new dependencies (`docs/tauri-plugin-decisions.md` unaffected), and no new Zustand store state. Width-tier measurement and overflow popover open state are ephemeral, local to the header component (matching `BranchSidebar.tsx` and `PrMoreMenu.tsx`).
- **Size-ceiling plan:** `src/features/review/ReviewHeader.tsx` stays under 200 lines by separating pure layout math (`reviewHeaderLayout.ts`), responsive DOM observation (`useReviewHeaderLayout.ts`), shared segmented view controls (`ReviewViewControls.tsx`), and the overflow popover (`ReviewHeaderOverflowMenu.tsx` built on the shared `src/components/ui/ToolbarOverflow.tsx`).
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
- Keeping the overflow popover lightweight and domain-free (`src/components/ui/ToolbarOverflow.tsx`) plus a minimal `useElementWidth` hook so sibling headers (`ChangesWorkspace`, `InspectHeader`, `StackedReviewHeader`, `FileViewHeader`) can also degrade cleanly at 300–500px without introducing a generic toolbar framework.

## Decisions

### 1. Width-tier measurement via `ResizeObserver` (mirroring `BranchSidebar.tsx`)
- **Choice:** Observe both the header (`headerRef`) and right-hand toolbar (`controlsRef`) with `ResizeObserver` in `useReviewHeaderLayout.ts`, mapping rendered width + explicit control profile (`standard`, `markdown`, `markdownPreview`, `editing`, `minimal`) to a typed `as const` tier union (`REVIEW_HEADER_TIER`: `"full" | "compact" | "overflow"`). Monotonic per-key threshold caching raises static baselines when translated controls (e.g. `de`/`ru`) exceed them, without oscillating.
- **Thresholds (pure function in `reviewHeaderLayout.ts`):**
  - When `observedWidth <= 0` (initial mount / layout-less DOM tests), default to `"full"` so existing tests and first-paint behavior remain backwards-compatible.
  - For standard text diffs (`standard`): `< 640` → `"overflow"`, `< 820` → `"compact"`, otherwise `"full"`.
  - For Markdown code diffs (`markdown`): `< 760` → `"overflow"`, `< 940` → `"compact"`, otherwise `"full"`.
  - For Markdown preview (`markdownPreview`): `< 460` → `"overflow"` (moves `Code | Preview` into `…`), `< 600` → `"compact"`, otherwise `"full"`.
  - For inline-edit mode (`editing`): `< 420` → `"overflow"` (switches `FileEditControls` to compact icon-only with tooltips and `aria-busy` spinner), `< 520` → `"compact"`, otherwise `"full"`.
  - For binary files (`minimal`): never needs `"overflow"`; `< 520` → `"compact"`, otherwise `"full"`.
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
  - Inside the shared `ToolbarOverflow` popover (`gp-pop`, `useDismiss(open, onClose, ref)` with Escape focus restoration and header-right `right-4 max-w-[calc(100%-2rem)]` anchoring so it never clips at 300px), render the shared controls (`MarkdownViewToggle`, `DiffLayoutToggle`, `DiffContextToggle`, `DiffWhitespaceSelect`) vertically stacked with clear section labels so changing any setting updates immediately and `Escape` closes the popover in capture phase before `useWorkspaceEscape` navigates back to the graph.
  - Inline-edit controls (`FileEditControls`: `Revert`, `Save`, `Done`) stay directly in the header with `whitespace-nowrap shrink-0`, switching to accessible icon-only buttons below `420px` so saving/reverting is never buried or clipped at `300px`.

### 3. Sibling header hygiene and narrow-pane responsiveness
- Add `whitespace-nowrap`, `shrink-0`, named breakpoint constants, and lightweight `useElementWidth` / `ToolbarOverflow` / `BackToGraphButton` reuse across sibling headers:
  - `DiffContextToggle.tsx` (shared `reviewSegmentTrack` + `reviewModeButton`)
  - `FileViewHeader.tsx` (`segBtn`, compact `FileEditControls` below `440px`, icon-only `Edit` below `440px`, hide stats below `540px`)
  - `InspectHeader.tsx` (`Commits` compact crumb below `480px`, `Copy path` always preserved, `ToolbarOverflow` below `860px` History / `740px` Compare)
  - `ChangesWorkspace.tsx` (container-responsive `tickToStage` hint, `ToolbarOverflow` + compact `BackToGraphButton` below `760px`, hide counts below `480px`)
  - `StackedReviewHeader.tsx` (extracted from `StackedReview.tsx`; `ToolbarOverflow` closing before opening AI Actions + compact `BackToGraphButton` below `680px`, hide counts below `480px`)

## Risks / Trade-offs

- **Threshold tuning across locales** → CJK labels are wider per semantic unit than English; choosing slightly generous thresholds (`820`/`640` standard, `940`/`760` Markdown) plus `whitespace-nowrap` guarantees zero wrapping even for German/Russian/Chinese labels. Because the thresholds live in one pure constant table in `reviewHeaderLayout.ts`, adjustments are trivial and unit-tested.
- **Happy-dom test compatibility** → Existing tests in `ReviewWorkspace.test.tsx` and `DiffWhitespaceSelect.test.tsx` render `ReviewHeader` without layout dimensions (`getBoundingClientRect().width === 0`). Defaulting `observedWidth === 0` to `"full"` ensures zero regressions in existing tests while new tests explicitly drive `MockResizeObserver` across all three tiers (matching `BranchNavigator.test.tsx`).
- **Popover clipping inside `overflow-hidden` containers** → `ReviewWorkspace` wraps its root `<main>` in `overflow-hidden`. Because `ReviewHeader` sits at the top of `<main>` and the popover opens downward (`top-[calc(100%+6px)] right-0 z-50`), it stays inside `<main>`'s bounds as long as `<main>` is taller than ~260px; we will verify z-index above the diff body.
