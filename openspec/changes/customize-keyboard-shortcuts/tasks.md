# Tasks

## 1. Shortcut Registry & Pure Override Helpers

- [x] 1.1 Split `src/lib/shortcuts.ts` into the `src/lib/shortcuts/` folder module (`registry.ts`, `labels.ts`, `overrides.ts`, `index.ts`) preserving all existing `@/lib/shortcuts` exports, and verify `bunx vitest run src/lib/shortcuts.test.ts` passes with no regressions.
- [x] 1.2 Implement `isCustomizableShortcut`, `ShortcutOverrides` / `CustomShortcutKeys`, override-aware `keysFor` / `matchesEvent` / `bindingParts` / `formatBinding` / `shortcutParts` / `formatShortcut`, expanded `KEY_LABELS` (punctuation, navigation, function keys, `Space`, `Tab`), `chordFromKeyboardEvent`, `findShortcutConflict`, `isSameShortcutKeys`, and `sanitizeShortcutOverrides` in `src/lib/shortcuts/`, and verify unit tests in `src/lib/shortcuts.test.ts` cover overrides, unassigned (`null`) entries, bare keys, modifier-only/otherMod rejection, customizable vs. fixed conflicts, expanded labels, and sanitizer fallback cases (`bunx vitest run src/lib/shortcuts.test.ts`).

## 2. Persisted UI Store Slice

- [x] 2.1 Create `src/store/ui/shortcuts.ts` with `ShortcutsSlice` (`shortcutOverrides`, `setShortcutOverride`, `resetShortcutOverride` with conflict-safe unbinding when restoring a claimed default, `resetAllShortcutOverrides`, `persistedShortcuts`) and wire it into `src/store/ui.ts` (`UiState`, `persistedUiState`, `merge` sanitization) and `src/store/ui/exports.ts`; verify new unit tests in `src/store/ui/shortcuts.test.ts` and updated persistence assertions in `src/store/ui.test.ts` pass (`bunx vitest run src/store/ui/shortcuts.test.ts src/store/ui.test.ts`).

## 3. Dispatcher & UI Hint Sync

- [x] 3.1 Update `useShortcutDispatch` in `src/components/chrome/useShortcuts.ts` to read `useUi.getState().shortcutOverrides`, match against merged bindings, ignore unassigned (`null`) shortcuts, and require a modifier (`mod` or `alt`) for `TERMINAL_SAFE` shortcuts while terminal focus is active; verify tests in `src/components/chrome/useShortcuts.test.ts` cover rebound triggers, bare keys outside inputs/terminal, bare-key suppression inside inputs and terminal, and unassigned no-ops (`bunx vitest run src/components/chrome/useShortcuts.test.ts`).
- [x] 3.2 Update live hint call sites (`src/components/chrome/overlays/shared.tsx` and `src/features/terminal/CommitAgentMessagesSettings.tsx`) to subscribe to `useUi((s) => s.shortcutOverrides)` and pass overrides to `shortcutParts` / `formatShortcut`, hiding menu badges when unassigned and switching to the unbound hint copy in `CommitAgentMessagesSettings`; verify menu and settings hint tests pass (`bunx vitest run src/components/chrome/overlays/menus/CommitContextMenu.test.tsx src/features/terminal/CommitAgentMessagesSettings.test.tsx`).

## 4. Localization Catalogs

- [x] 4.1 Add new Settings → Keyboard Shortcuts UI strings (modified badge, not-set label, recording prompt, conflict warning for replaceable vs. fixed shortcuts, replace/choose-another buttons, per-row reset label, reset-all button, recording hints) and `prompts.aiActionsHintUnbound` across all 6 shipped locales (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`) in `src/lib/i18n/locales/*/settings.json` and `terminal.json`; verify `bunx vitest run src/lib/i18n/catalogParity.test.ts` passes.

## 5. Settings Shortcuts Panel & Recorder UI

- [x] 5.1 Implement `src/components/chrome/settings/shortcuts-panel/useShortcutRecorder.ts` managing recording state, capture-phase `keydown` listener, `useEscapeOwner` integration (Escape cancels recording or conflict without closing Settings), unmodified `Backspace`/`Delete` reset to default, and conflict state transitions; verify hook behavior through component tests in `ShortcutsPanel.test.tsx`.
- [x] 5.2 Implement `src/components/chrome/settings/shortcuts-panel/ShortcutRow.tsx` and update `src/components/chrome/settings/shortcuts-panel/ShortcutsPanel.tsx` with customizable vs. read-only rows, recording visual state, Modified indicator, Not-set state, inline conflict resolution banner (Replace + Choose another for customizable conflicts; warning + Choose another only for fixed conflicts), per-row reset control, and conditional Reset-all header action with dark-mode styles and focus rings; verify `bunx vitest run src/components/chrome/settings/shortcuts-panel/ShortcutsPanel.test.tsx` covers every user interaction and Escape ownership.

## 6. Integration & Definition-of-Done Checks

- [x] 6.1 Run frontend typecheck, lint, full test suite, production bundle build, size ceiling ratchet, and import-cycle ratchet inside `GitLane/` (`bun check && bun run lint && bun run test && bun run build && bun run sizes && bun run cycles`) and verify all checks exit 0.
