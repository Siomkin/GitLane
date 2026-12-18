# Tasks

## 1. Persisted Collapse State & Shell Layout

- [ ] 1.1 Add `RIGHT_RAIL_WIDTH = 44`, persisted `rightPanelCollapsed` (default `false`), `setRightPanelCollapsed`, and `toggleRightPanelCollapsed` to `src/store/ui/panels.ts` (and wire through `src/store/ui.ts`); add/update unit tests covering default and persisted state and verify with `bun run test -- src/store/ui/`.
- [ ] 1.2 Update `shellLayoutColumns` in `src/app-shell/shellLayout.ts` to accept `rightPanelCollapsed` and reserve the `44px` rail track in `inspect` and `inspect-pinned` layouts; add unit tests in `src/app-shell/shellLayout.test.ts` and verify with `bun run test -- src/app-shell/shellLayout.test.ts`.

## 2. Slim Utility Rail & Collapse Trigger

- [ ] 2.1 Add `PanelRightCloseIcon` and `PanelRightOpenIcon` stroke glyphs to `src/components/ui/icons.tsx` (matching existing `1.7–1.8px` monochrome stroke style) and verify `bun check` passes.
- [ ] 2.2 Create `src/features/changes/RightPanelRail.tsx` implementing the `44px` slim utility rail (expand button, WIP button with live amber count badge, Details button, Files button with changed-file count badge, and bottom stacked `+N / -M` + compact short SHA) with full light/dark token styling and focus rings; add `src/features/changes/RightPanelRail.test.tsx` covering expand and direct-jump actions and verify with `bun run test -- src/features/changes/RightPanelRail.test.tsx`.
- [ ] 2.3 Add the collapse button (`PanelRightCloseIcon`) to the right edge of the header in `src/features/changes/RightPanel.tsx` (adjusting the `@container` Checkout breakpoint if needed so `280px` stays non-overlapping) and wire `rightPanelCollapsed` in `src/App.tsx` to swap `Resizer` + `RightPanel` for `<RightPanelRail />`; update `src/features/changes/RightPanel.test.tsx` and `src/App.test.tsx` and verify with `bun run test -- src/features/changes/RightPanel.test.tsx src/App.test.tsx`.

## 3. Verification & Definition of Done

- [ ] 3.1 Run frontend verification gates (`bun check`, `bun run lint`, `bun run test:coverage && bun run coverage`, `bun run sizes`, `bun run cycles`, and `bun run build`) and confirm zero errors or ratchet regressions.
