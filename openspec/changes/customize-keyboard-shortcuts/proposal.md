# Proposal

> **Tracking:** GitHub issue #709 (no Jira `GL-xx` key).  
> **Process scope:** Frontend only (`src/lib/shortcuts.ts`, `src/store/ui/`, `src/components/chrome/`, `src/features/`, `src/lib/i18n/locales/`). No Rust, Tauri IPC, or plugin changes.  
> **Spec delta:** New capability `openspec/specs/chrome/keyboard-shortcuts/spec.md`.

## Why

GitLane's Settings → Keyboard Shortcuts panel is currently read-only, forcing every user onto fixed defaults. On Windows and Linux, some default chords collide with IMEs or background software, while vim-oriented and compact-laptop users cannot rebind awkward multi-key combinations to ergonomic alternatives.

## What Changes

- **Customizable global command shortcuts**: Allow rebinding all 14 single-chord `ShortcutKind.Global` commands (`RepoTabPrev`, `RepoTabNext`, `ViewCommits`, `ViewPulls`, `OpenNavigator`, `OpenSettings`, `ToggleTerminal`, `Review`, `AiActions`, `Push`, `Pull`, `NewBranch`, `Stash`, `BackToGraph`) directly inside Settings → Keyboard Shortcuts, including bare single-key bindings (without modifiers).
- **Interactive shortcut recorder in Settings**: Clicking a customizable row enters recording mode and captures the next non-modifier keypress (normalized to `KeyboardEvent.code` and abstract `mod`/`shift`/`alt` semantics). `Escape` cancels recording without closing Settings; `Delete`/`Backspace` resets that shortcut to its default.
- **Conflict detection & resolution**: When a recorded chord collides with another customizable shortcut, prompt the user to either replace it (unbinding the displaced shortcut so it shows as unassigned until rebound or reset) or pick another chord. Colliding with a fixed/non-customizable shortcut warns and requires picking another chord.
- **Per-item and global reset + modified indicator**: Show a visible "Modified" indicator on customized (or unbound) rows, a per-row reset control, and a top-level "Reset all" control when any override exists.
- **Single source of truth across dispatch & UI hints**: Merge persisted overrides with the `SHORTCUTS` registry in `lib/shortcuts` so the global dispatcher (`useShortcuts` / `useChromeShortcuts`), Settings panel, context menus, and settings hints stay in sync.
- **Persisted store slice with sanitization**: Persist per-shortcut overrides in the `ui` Zustand store (`gitlane.ui`), following `src/store/ui/graphColumns.ts` for slice layout, `persistedUiState` integration, and defensive sanitization on hydration.
- **Localized UI strings**: Add translations for all new Settings strings across all 6 shipped locales (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`).

## Non-goals

- Rebinding contextual/in-app form or navigation shortcuts (`HistorySearch`, `GraphNav`, `FileListNav`, `DifferenceNav`, `DiffFileNav`, `EditorSave`, `SubmitForm`, `Dismiss`) or multi-key range bindings (`RepoTabByIndex`, `1…9`).
- Multi-key chord sequences (e.g. `g g` or `⌘K ⌘S`) or per-repository keymaps.
- Import/export of keymap files or cloud sync of shortcuts.
- Any backend, Rust, or Tauri IPC changes.

## Capabilities

### New Capabilities

- `chrome/keyboard-shortcuts`: Customizing, recording, validating, resetting, persisting, and dispatching user-defined overrides for global command keyboard shortcuts, and reflecting effective bindings across UI hints.

### Modified Capabilities

<!-- None. Existing chrome/overlays (EditorSave physical-key matching) and chrome/localization (catalog parity) requirements remain unchanged. -->

## Impact

- **Registry (`src/lib/shortcuts.ts`)**: Pure override merging (`ShortcutOverrides`), customizability predicate, conflict lookup, expanded `KEY_LABELS` for arbitrary recorded physical keys, and `KeyboardEvent` chord normalization.
- **Store (`src/store/ui/shortcuts.ts` + `src/store/ui.ts`)**: New persisted slice copied from the `src/store/ui/graphColumns.ts` pattern (`persistedKeys`, `sanitizeShortcutOverrides`, `merge` hydration).
- **Dispatcher (`src/components/chrome/useShortcuts.ts`)**: Reads overrides from `useUi.getState()`, honors unbound (`null`) overrides, and guards `TERMINAL_SAFE` so a bare-key override never steals typing while the terminal has focus.
- **UI & hints**: `src/components/chrome/settings/shortcuts-panel/` expanded into a small folder module (container + row/recorder + conflict prompt, reusing `useEscapeOwner` from `src/components/chrome/overlays/dialogs/frame.tsx` as in `CommitAsZone.tsx`); live hint call sites (`src/components/chrome/overlays/shared.tsx`, `src/features/terminal/CommitAgentMessagesSettings.tsx`) read merged overrides.
- **Secrets / Auth / IPC risk**: None. Overrides are purely local UI key-code preferences persisted in `localStorage` via `gitlane.ui`; no IPC commands, credentials, tokens, or network requests are involved.
