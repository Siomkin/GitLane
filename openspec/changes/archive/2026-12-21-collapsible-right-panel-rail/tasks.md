# Tasks

## 1. Persisted Collapse State & Shell Layout

- [x] 1.1 Add `RIGHT_RAIL_WIDTH = 44`, persisted `rightPanelCollapsed` (default `false`), `setRightPanelCollapsed`, `toggleRightPanelCollapsed`, and `sanitizeRightPanelCollapsed` to `src/store/ui/panels.ts` and wire the sanitizer into `merge()` in `src/store/ui.ts`; add/update unit tests covering default, persisted, and corrupt-storage state and verify with `bun run test -- src/store/ui/ src/store/ui.test.ts`.
- [x] 1.2 Update `shellLayoutColumns` in `src/app-shell/shellLayout.ts` to accept `rightPanelCollapsed` and reserve the `44px` rail track (with `6px` gutter and `leftTrack` clamped against `44px` in `inspect-pinned`); add unit tests in `src/app-shell/shellLayout.test.ts` and verify with `bun run test -- src/app-shell/shellLayout.test.ts`.

## 2. Hover-Reveal Seam Control, Slim Utility Rail & Localization

- [x] 2.1 Add `PanelRightCloseIcon` and `PanelRightOpenIcon` stroke glyphs to `src/components/ui/icons.tsx` (matching existing `1.7–1.8px` monochrome stroke style) and add the `rightPanel.collapse`, `rightPanel.expand`, `rightPanel.railAria`, `rightPanel.wipJump`, `rightPanel.detailsJump`, and `rightPanel.filesJump` keys across all 6 `changes.json` locale files (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`).
- [x] 2.2 Extend `src/components/ui/Resizer.tsx` with the optional domain-free `collapseAction` prop rendering the top-aligned hover-reveal floating pill (`150ms` hover-in delay, `focus-visible:opacity-100`, hidden while dragging, `stopPropagation` on `mousedown`); add unit tests in `src/components/ui/Resizer.test.tsx` and verify with `bun run test -- src/components/ui/Resizer.test.tsx`.
- [x] 2.3 Create `src/features/changes/RightPanelRail.tsx` implementing the `44px` slim utility rail (expand button at top `h-12` slot, WIP button using `changes` distinct path count and `selectWipGuarded()`, Details button with active selection's changed-file count badge, Files button for the repo-tree tab without diff-count badge, and bottom stacked `+add / -del` + compact SHA/stash/range/multi-commit identity) with full light/dark token styling and focus rings; add `src/features/changes/RightPanelRail.test.tsx` and verify with `bun run test -- src/features/changes/RightPanelRail.test.tsx`.
- [x] 2.4 Wire `rightPanelCollapsed` in `src/App.tsx` to pass `collapseAction` to `key="right-resizer"` when expanded and swap `Resizer` + `RightPanel` for a `6px` spacer + `<RightPanelRail />` when collapsed; update `src/App.test.tsx` and verify with `bun run test -- src/App.test.tsx`.

## 3. Verification & Definition of Done

- [x] 3.1 Run frontend verification gates (`bun check`, `bun run lint`, `bun run test:coverage && bun run coverage`, `bun run sizes`, `bun run cycles`, and `bun run build`) and confirm zero errors or ratchet regressions.
