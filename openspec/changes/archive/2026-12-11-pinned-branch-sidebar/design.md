# Design

## Context

See `proposal.md` for motivation and scope. Currently:
- `ActionBar.tsx` renders `SegTab` (`Commits | PRs`) first, followed by the branch trigger button (`navRef`) with an inline `w-[560px]` absolute dropdown (`top-[calc(100%+6px)]`).
- `BranchNavigator.tsx` hardcodes a `392px` body height (`LIST_HEIGHT`) and renders a fixed `152px` `CategorySidebar` beside the virtualized list.
- `App.tsx` and `src/app-shell/shellLayout.ts` compute the workspace CSS grid from `deriveShellLayout({ view })` (`"conflict" | "pulls" | "inspect"`), where `"inspect"` currently renders `CenterWorkspace + Resizer + RightPanel`.
- `src/store/ui/navigator.ts` persists `navViewMode`, `pinnedNavRefsByRepo`, and `collapsedNavGroupsByRepo`; `src/store/ui/panels.ts` persists clamped `leftWidth`, `rightWidth`, and `graphWidthsByRepo`.

## Goals / Non-Goals

**Goals:**
- Support unpinned full-height left overlay (default) and docked persistent resizable left sidebar with instant pin/unpin toggle.
- Keep `BranchNavigator` virtualization, `/` tree grouping, search auto-expand, ref pinning, context menus, and drag-and-drop fully functional in both modes.
- Keep all changes strictly in the React frontend + Zustand UI store (`useUi`) with zero new dependencies and zero Rust/IPC changes.

- **Non-Goals:**
  - No reordering or restyling of `ActionBar` (`Commits | PRs` stays first on the far left, followed by the existing branch trigger button).
  - No Rust/libgit2/git-CLI/forge/IPC work (graph layout stays in Rust; frontend only adjusts CSS grid columns and container sizing).
- No new Tauri plugin or npm/bun dependency (verified against `docs/tauri-plugin-decisions.md`).
- No change to `BranchRow` single-click reveal vs. double-click checkout behavior.

## Engine & Store Ownership

- **Backend / IPC engine:** None (frontend-only change; no Tauri commands added or modified).
- **Zustand store:** `useUi` (`src/store/ui.ts`), specifically:
  - `src/store/ui/navigator.ts`: add `navPinned: boolean` (default `false`, global, persisted), `toggleNavPinned: () => void`, `setNavPinned: (pinned: boolean) => void`, plus a `navFocusSeq: number` transient counter (or focus request action `focusNavSearch`) so `ActionBar` trigger clicks and `ShortcutId.OpenNavigator` cleanly focus the pinned sidebar's search input without DOM queries across components. Add `sanitizeNavPinned(value: unknown): boolean`.
  - `src/store/ui/panels.ts`: add `navSidebarWidth: number` (default `300`, clamped `250..520`, persisted) and `adjustNavSidebarWidth: (dx: number) => void`.
  - `src/store/ui.ts`: wire `sanitizeNavPinned` and `sanitizeNavSidebarWidth` into persisted state hydration (`merge`), and keep `navPinned` / `navSidebarWidth` out of `RepoSwitchReset` so pinning survives repo switches.
  - `overlayOpenNavigator(s)`: return `s.navOpen && !s.navPinned` so workspace shortcuts stay enabled whenever the navigator is docked.

## Decisions

### 1. Docked sidebar layout variant (Variant B selected)

In the unpinned full-height overlay (`520px` wide), `BranchNavigator` renders its existing `152px` labeled `CategorySidebar` beside the ref tree. When docked permanently beside `CenterWorkspace` and `RightPanel` (`374px`), `560px` would starve the commit graph on 1280–1440px screens. Three docked layouts were evaluated:

- **Variant B (Selected — Adaptive Dual-Pane Slim Icon Rail, `300px` default, `250–520px` range):** Reuses `CategorySidebar` directly by adding a `compact` mode: when docked at width `< 440px`, `CategorySidebar` collapses into a `37px` monochrome vertical icon rail (`5px` horizontal padding + `26px × 26px` icon buttons with `14px` glyphs + `1px` right border, matching the borderless `26px × 26px` ghost pin button at `5px` left padding directly above it so all icons share one `18px` vertical centerline) with accessible labels and `title` tooltips showing category name + count; when dragged `>= 440px` (or rendered in the `520px` unpinned overlay), it renders the full `152px` labeled category sidebar. Preserves the existing two-pane mental model and maximizes vertical ref list space with minimal refactoring. The pin button is a compact borderless ghost button in the same muted icon grey as adjacent toolbar icons (outline `PinIcon` when unpinned, filled `PinFilledIcon` when pinned — no border, bright highlight, or accent wash) so it stays visually quiet and keeps the rail slim.
- **Variant A (Rejected alternative — Compact Horizontal Category Strip, `280px` default, `220–440px` range):** Replaced `CategorySidebar` with a separate 6-column horizontal icon+count strip below search; rejected because it diverged from the current two-pane design and required a separate category component.
- **Variant C (Rejected alternative — Pure Collapsible Accordion Tree, `260px` default, `210–420px` range):** Removed category isolation tabs in docked mode in favor of collapsible top-level section headers; rejected because it changed the category navigation model and required extra section-collapse state.

### 2. Full-height unpinned overlay placement

- **Decision:** Render the unpinned full-height overlay inside the workspace positioned container in `App.tsx` (`<div className="relative flex min-h-0 flex-1 flex-col">`, `z-30` — below `AppOverlays` context menus/dialogs at `z-50` and `TerminalLayer` as appropriate) anchored at `top-0 left-2.5 bottom-2.5 w-[520px]`, rather than nested inside `ActionBar`'s `h-12` button wrapper.
- **Why:** Mounting inside the workspace container gives true full workspace height (`top-0 bottom-2.5`) automatically without fragile `calc(100vh - ...)` arithmetic across macOS/Windows/Linux titlebars, error banners, or advisory banners, and guarantees the overlay floats above the commit graph without touching CSS grid tracks.
- **Dismissal:** Keep a shared ref/selector check (or `data-nav-trigger` attribute on the `ActionBar` branch trigger button) so clicking the trigger toggles `navOpen` cleanly without `useDismiss` firing a close-then-reopen race, while clicking anywhere else outside the overlay dismisses it (and still stands down when `navOverlayBlocking` is true for row context menus / confirm dialogs).

### 3. Shell grid derivation in `shellLayout.ts`

- **Decision:** Extend `ShellLayoutInput` with `navPinned: boolean` and add a fourth layout arm `"inspect-pinned"` (or pass `navPinned` into `shellLayoutColumns` for `"inspect"`):
  - `inspect` + `navPinned === false`: `minmax(0,1fr) 6px clamp(280px, 34vw, ${rightWidth}px)` (unchanged)
  - `inspect` + `navPinned === true`: `${navSidebarWidth}px 6px minmax(0,1fr) 6px clamp(280px, 34vw, ${rightWidth}px)`
  - `pulls` and `conflict`: unchanged (`LeftPanel` owns the left pane in `pulls`; `conflict` stays full-bleed). On narrow windows (`max-[960px]:hidden` or similar responsive guard matching `LeftPanel`'s `max-[820px]:hidden`), avoid crushing the graph below usability.
- **Why:** Keeps `shellLayout.ts` as the single source of truth so CSS `grid-template-columns` and JSX children in `App.tsx` can never drift apart.

### 4. Pinning transition & `BranchNavigator` virtualization

- **Decision:** Replace the fixed `style={{ height: LIST_HEIGHT }}` container in `BranchNavigator.tsx` with `flex-1 min-h-0`, keeping `LIST_HEIGHT = 392` only as the zero-height fallback in `observeListRect` (for pre-layout frames and happy-dom unit tests).
- **Focus management:** Only pass `autoFocus` to the search input when `mode === "overlay"`. When `mode === "docked"`, subscribe to `navFocusSeq` and call `inputRef.current?.focus()` + `.select()` in a `useEffect` only when `navFocusSeq > 0`, so launching the app with a pinned sidebar does not steal keyboard focus from the commit graph.
- **Pin/Unpin transitions:**
  - `toggleNavPinned()`: when transitioning `false -> true`, set `{ navPinned: true, navOpen: false }`; when transitioning `true -> false`, set `{ navPinned: false, navOpen: false }`.
  - In `ActionBar`: when `navPinned` is `true`, clicking the branch trigger calls `focusNavSearch()` (or opens the overlay if the user is in `pulls` mode where the pinned sidebar is yielded to `LeftPanel`). When `navPinned` is `false`, clicking toggles `navOpen` as before.
  - In `useRowActions.ts` and `NavEmptyState.tsx`: `closeNav()` already only sets `navOpen: false`, which naturally closes the overlay when unpinned and leaves the docked sidebar mounted when pinned.

### 5. Size-Ceiling & Modularity Plan

`BranchNavigator.tsx` (287 lines), `ActionBar.tsx` (269 lines), and `src/store/ui.ts` (331 lines) are already in the 201–400 "look" band (`bun run sizes` ratchet). To keep every file well below the 400-line ceiling and preserve SRP:
- Extract `NavigatorHeader.tsx` (borderless `26px` ghost pin button + search input + `ViewModeToggle`) under `src/components/navigation/branch-navigator/`, and extend existing `CategorySidebar.tsx` (47 lines) with a `compact?: boolean` prop for the `37px` docked icon rail (`width < 440px`, aligned on the same `5px` left / `26px` button axis as the pin button).
- Extract `BranchNavigatorOverlay.tsx` (overlay wrapper + `useDismiss` wiring) and `BranchSidebar.tsx` (docked `<aside>` wrapper matching `LeftPanel.tsx` chrome) under `src/components/navigation/branch-navigator/`.
- Removing the inline dropdown + `useDismiss` logic from `ActionBar.tsx` reduces `ActionBar.tsx` below its current line count.
- State additions go into `src/store/ui/navigator.ts` (109 lines) and `src/store/ui/panels.ts` (36 lines), adding only ~4 lines to `src/store/ui.ts`.

## Risks / Trade-offs

- **Click-trigger double-toggle with moved overlay:** Moving the overlay out of `ActionBar`'s `navRef` means a click on the trigger button is technically outside the overlay DOM subtree → **Mitigation:** Mark the branch trigger button with a shared ref or `data-nav-trigger` attribute and exclude it from `BranchNavigatorOverlay`'s outside-press dismissal handler, covered by unit tests in `ActionBar.test.tsx` / `App.test.tsx`.
- **Context menu z-index & dismissal suspension:** Right-clicking a branch row inside the overlay raises an `AppOverlays` context menu (`navOverlayBlocking`) → **Mitigation:** Preserve the exact `useDismiss(navOpen && !navOverlayBlocking, ...)` guard in `BranchNavigatorOverlay` so clicking a context menu item never dismisses the overlay prematurely.
- **Narrow desktop windows with 3 columns (`sidebar + graph + inspector`):** On screens `< 1000px`, a `300px` left sidebar + `374px` right inspector could squeeze the commit graph → **Mitigation:** Clamp both sidebars with CSS `clamp()` / min widths (`navSidebarWidth` clamped `250..520px`, right inspector already uses `clamp(280px, 34vw, rightWidth)`).
