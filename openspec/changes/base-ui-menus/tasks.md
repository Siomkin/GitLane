# Tasks

## 1. Shared primitives

- [x] 1.1 Record the current `bun run build` chunk sizes in this file for the comparison in 6.3; verify the numbers are written down
- [x] 1.2 Add `src/components/ui/menu.tsx` wrapping `@base-ui/react/menu` (root, trigger, content, item, checkbox item, radio group/item, group label, separator), portaling into `.gp-root` like `popover.tsx`; verify with `src/components/ui/menu.test.tsx` covering Up/Down, wrap, Home/End, type-ahead, Enter, disabled items and Escape
- [x] 1.3 Close menus and popovers on window blur in the shared roots of `menu.tsx` and `popover.tsx`; verify with one test each, and that the `RefOverflowPopover` and `WorkingDisplayPopover` tests still pass
- [x] 1.4 Make `src/hooks/useFocusTrap.ts` ignore Tab while focus is inside our popup `data-slot` elements, leaving the companion registry in place for now; verify with a test of a popover opened inside `ModalFrame`

## 2. Context menus

- [x] 2.1 Rebuild `MenuPanel` in `src/components/chrome/overlays/shared.tsx` on `ui/menu` with a point anchor and `closeOnClick={false}`, keeping its props, `MenuItem` type, groups, headings, disabled reasons and rail styling; verify `contextMenus.test.tsx` passes with native `disabled` assertions changed to `aria-disabled`
- [x] 2.2 Add `MenuPanel` tests for inline submenus: Enter expands, Down enters the children, expanding a second collapses the first; verify they pass
- [x] 2.3 Add tests that an item opening a prompt or confirm leaves it open with focus inside, and that an outside press closes the menu without selecting the row below; verify they pass
- [x] 2.4 Run every suite under `src/components/chrome/overlays/` and fix role or disabled assertions only; verify no menu caller file needed a behavior change
- [x] 2.5 Move `ActionMenu.tsx` with `DropActionRow` and `DropResetModes` to `ui/menu`, keeping the fast-forward probe and reset accordion; verify `actionMenu.test.tsx` and `ActionMenu.test.tsx` pass with an added arrow-key case

## 3. Button-triggered menus

- [x] 3.1 Convert `GraphColumnsChecklist` to checkbox items and move `GraphColumnsPopover` and `GraphColumnsContextMenu` together; verify toggling keeps the menu open, the last visible column cannot be turned off, and Reset works from the keyboard
- [x] 3.2 Move `AppearanceMenu.tsx` to a radio group, still listing the other two options; verify its existing tests pass, including close on blur
- [x] 3.3 Move `ConflictViewMenu.tsx` to a radio group; verify Escape returns focus to the trigger
- [x] 3.4 Move `CommitSplitButton.tsx`; verify `CommitComposer.test.tsx` passes and unavailable commit actions expose their reason
- [x] 3.5 Move `AgentOverflowMenu.tsx`, keeping "copy install command" open to show its feedback; verify `AiAgentsSettings.test.tsx` passes and Escape leaves Settings open
- [x] 3.6 Move `PrMoreMenu.tsx` and `PrMergeMenu.tsx`, with "delete branch after merge" as a checkbox item; verify the menu stays open while checkout runs and the merge confirmation still states the branch deletion

## 4. Popovers

- [x] 4.1 Move `AgentActionControl.tsx` to `ui/popover` and drop its menu roles; verify Tab reaches the model control inside the AI actions dialog and that opening it never probes an adapter
- [x] 4.2 Move `CommitIdentitySelector.tsx`, `AvatarSeedPicker.tsx` and `GraphColorPicker.tsx`; verify their tests pass and Escape closes only the popover inside Settings
- [x] 4.3 Move `IdentityChip.tsx`, `MergeHistoryControls.tsx` and `ProviderIndicator.tsx`; verify their tests pass
- [x] 4.4 Move `ToolbarOverflow.tsx` and `PlannedPicker` in `PrMeta.tsx`; verify an action that opens a dialog from the toolbar overflow returns focus to the trigger when that dialog closes

## 5. Remove the old code

- [x] 5.1 Delete `useFixedPopover`, `useFittedMenuPosition`, `Backdrop`, `useDismiss` and the companion registry in `useFocusTrap`, with their tests; verify a search of `src/` finds no references, including comments
- [x] 5.2 Update the overlay guidance in `docs/architecture/frontend.md` and `docs/rules/architecture-rules-react.md` to name `ui/menu` and `ui/popover` as the only way to build these surfaces; verify neither mentions a deleted helper
- [x] 5.3 Remove stale entries from `scripts/coverage-baseline.json` and the size baselines; verify `bun run sizes` and the coverage ratchet pass

## 6. Integration checks

- [x] 6.1 Run `bun check`, `bun run lint`, `bun run cycles`, `bun run sizes`, `bun run build`, and `bun run test:coverage && bun run coverage`; verify all pass
- [x] 6.2 In `bun run tauri dev`, check light and dark: context menus near each window corner, right-click on a second row while a menu is open, dismissing over a commit row, a submenu expanded at the bottom edge, and menus inside Settings and the AI actions dialog; verify each matches the spec
- [x] 6.3 Compare chunk sizes with 1.1 and record the difference here; verify the initial chunk growth is stated
- [x] 6.4 Repeat 6.2 on Windows and Linux, or move it to `docs/manual-verification-backlog.md` with the user's agreement; verify one of the two is done

## Chunk sizes (1.1, 6.3)

Startup JavaScript is `index` plus the preloaded `vendor` chunks, without the lazy
markdown, terminal and avatar chunks.

| | Before | After | Difference |
| --- | --- | --- | --- |
| Startup JavaScript | 2,387.6 kB (667.2 kB gzip) | 2,423.9 kB (680.8 kB gzip) | +36.3 kB (+13.6 kB gzip) |
| `index` CSS | 171.5 kB (25.0 kB gzip) | 174.7 kB (25.3 kB gzip) | +3.2 kB (+0.3 kB gzip) |

## Verification notes

6.2 was run on macOS (WebKit) on 2026-12-23 with a debug app bundle instead of
`bun run tauri dev`, so the production content security policy applied, against a scratch
repository. All listed cases matched the spec. The pull request menus were not opened there,
because the scratch repository has no remote; their tests cover them.

6.4 was moved to `docs/manual-verification-backlog.md` (Sitting A) with the user's agreement.
Windows and Linux are not checked yet.
