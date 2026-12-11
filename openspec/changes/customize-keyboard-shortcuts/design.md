# Design

## Context

GitLane's keyboard shortcut system currently consists of a pure data registry (`src/lib/shortcuts.ts`, 323 lines), a dual global dispatcher (`useChromeShortcuts` and `useShortcuts` in `src/components/chrome/useShortcuts.ts`, 289 lines), a read-only Settings panel (`src/components/chrome/settings/shortcuts-panel/ShortcutsPanel.tsx`, 62 lines), and hint call sites (`src/components/chrome/overlays/shared.tsx`, `src/features/terminal/CommitAgentMessagesSettings.tsx`, etc.). See `proposal.md` for motivation and scope.

Architectural constraints:
- **Engine / IPC:** Frontend-only. No Rust, `libgit2`, `git` CLI, forge provider, Tauri plugin, or IPC changes. No new npm/bun packages required (`docs/tauri-plugin-decisions.md` unaffected).
- **Layer boundaries (`oxlint`):** `src/lib/` MUST NOT import from `@/store`. Pure registry functions stay store-free and take an optional `overrides` map; stores/hooks/components supply `useUi`'s `shortcutOverrides`.
- **Persistence:** `useUi` (`src/store/ui.ts`, `name: "gitlane.ui"`) persists global preferences via `persistedUiState` and defensively sanitizes them in `merge` (copying `src/store/ui/graphColumns.ts`).
- **Escape ownership:** Modal dialogs and nested interactive controls inside Settings coordinate Escape via `useEscapeOwner` (`src/components/chrome/overlays/dialogs/frame.tsx`, as used in `CommitAsZone.tsx`).
- **Size ceiling (`bun run sizes`):** React/TS files must stay under 400 lines (look/split band: 201–400). `src/lib/shortcuts.ts` is already 323 lines and must split cleanly rather than grow past 400.

## Goals / Non-Goals

**Goals:**
- Provide a single merged view (`registry ⊕ overrides`) consumed by the dispatcher, Settings panel, context menus, and inline hints.
- Keep `src/lib/shortcuts` pure, deterministic, and testable without React or Zustand.
- Represent both custom bindings and explicit unbindings (`null`) cleanly in persisted state, with defensive sanitization against unknown IDs, non-customizable IDs, malformed chords, and duplicate effective bindings.
- Prevent bare-key overrides from interfering with typing in inputs or the focused integrated terminal.
- Keep every touched or new file well below the 400-line ceiling.

**Non-Goals:**
- Multi-step key sequences, per-repository overrides, or import/export files.
- Rebinding `ShortcutKind.Contextual` entries or multi-code range entries (`RepoTabByIndex`).
- Changing the `gitlane.ui` persist schema version (adding an optional field with a defensive `merge` sanitizer is backward-compatible with v2 payloads).

## Decisions

### 1. Override data model: `Partial<Record<ShortcutId, CustomShortcutKeys | null>>`
Each entry in `ShortcutOverrides` maps a customizable `ShortcutId` to either:
- `{ mod?: boolean; shift?: boolean; alt?: boolean; code: string }` — a single-key custom binding using the existing platform-abstract `mod` semantics (`⌘` on macOS, `Ctrl` on Windows/Linux) and physical `KeyboardEvent.code`.
- `null` — explicitly unassigned (produced when a conflict replacement displaces this shortcut).
- Absent key — uses the registry default (`keysFor(shortcut, isMac)`).

*Rationale:* Storing only deltas keeps storage minimal, automatically picks up future default changes for untouched shortcuts, makes "is modified" a simple `Object.prototype.hasOwnProperty.call(overrides, id)` check, and distinguishes "unassigned" (`null`) from "default" (`undefined`).
*Alternatives considered:* Storing a full copy of all 23 shortcuts (drifts when new shortcuts ship or defaults change); swapping instead of unbinding on conflict (rejected in favor of standard IDE unbind semantics).

### 2. Pure helper API & folder split for `src/lib/shortcuts/`
Split `src/lib/shortcuts.ts` (323 lines) into a folder module preserving the exact `@/lib/shortcuts` import path:
- `src/lib/shortcuts/registry.ts` — `ShortcutScope`, `ShortcutKind`, `ShortcutId`, `ShortcutKeys`, `Shortcut`, `SHORTCUTS`, `isCustomizableShortcut(shortcut)`.
- `src/lib/shortcuts/labels.ts` — Expanded `KEY_LABELS` map covering punctuation, navigation, function keys (`F1`–`F12`), Space, Tab, etc., plus `keyLabel`, `bindingParts`, `formatBinding`, `shortcutParts`, `formatShortcut`.
- `src/lib/shortcuts/overrides.ts` — `CustomShortcutKeys`, `ShortcutOverrides`, `keysFor(shortcut, isMac, overrides?)`, `matchesEvent(shortcut, event, isMac, overrides?)`, `chordFromKeyboardEvent(event, isMac)`, `findShortcutConflict(targetId, keys, isMac, overrides)`, `isSameShortcutKeys(a, b)`, `sanitizeShortcutOverrides(raw, isMac?)`.
- `src/lib/shortcuts/index.ts` — Barrel re-exporting the public API so all existing callers continue importing from `@/lib/shortcuts` unchanged.

*Rationale:* Avoids exceeding the 400-line ceiling on `shortcuts.ts`, keeps `src/lib/` free of store imports, and preserves backward compatibility for callers that don't pass `overrides` (defaulting to `{}`).

### 3. Customizability predicate & conflict detection
- `isCustomizableShortcut(shortcut)`: `shortcut.kind === ShortcutKind.Global && typeof shortcut.keys.code === "string"`. This cleanly selects the 14 single-chord global commands and excludes `RepoTabByIndex` (`string[]`) and all 10 `ShortcutKind.Contextual` bindings (including `GraphSelect` for bare `Enter`/`Space` and `GraphSelectAdditive` for `⌘/Ctrl+Space` commit-row selection) without maintaining a second manual list.
- `chordFromKeyboardEvent(event, isMac)`:
  - Ignores pure modifier keys (`MetaLeft/Right`, `ControlLeft/Right`, `ShiftLeft/Right`, `AltLeft/Right`, `CapsLock`, `OSLeft/Right`, `Fn`).
  - Rejects reserved focus-traversal chords (`Tab` and `Shift+Tab`, via `isReservedShortcutKeys`) in recording, store writes, and persistence sanitization.
  - Rejects `otherMod` (`ctrlKey` on macOS, `metaKey` on Windows/Linux) since `ShortcutKeys` only models platform `mod`, `shift`, and `alt` (matching `matchesEvent`'s exact modifier discipline).
  - Returns `{ code: event.code, ...(mod && { mod: true }), ...(shift && { shift: true }), ...(alt && { alt: true }) }`.
- `findShortcutConflict(targetId, candidate, isMac, overrides)`:
  - Checks all other `SHORTCUTS` available on the current platform (`effective = keysFor(other, isMac, overrides)`).
  - Handles multi-code and contextual fixed shortcuts too (e.g., `⌘1` collides with `RepoTabByIndex`'s `DIGIT_CODES`; `ArrowUp`/`Shift+ArrowUp` collide with `GraphNav`; `Enter`/`Space` and `Shift+Enter`/`Shift+Space` collide with `GraphSelect`; `⌘/Ctrl+Space` and `⌘/Ctrl+Shift+Space` collide with `GraphSelectAdditive`, modeled via `optionalShift: true` on those fixed contextual entries).
  - Returns `{ shortcut: other, replaceable: isCustomizableShortcut(other) } | null`.
  - Note: Recording the same chord as `targetId`'s own default clears `overrides[targetId]` rather than keeping a redundant override.

### 4. Store slice (`src/store/ui/shortcuts.ts`) & conflict-safe mutations
Add a new `ShortcutsSlice` to `useUi` following `src/store/ui/graphColumns.ts`:
- State: `shortcutOverrides: ShortcutOverrides` (default `{}`).
- Actions:
  - `setShortcutOverride(id, keys, isMac, replaceConflictId?)`: if `keys` equals the default `keysFor(shortcut, isMac)`, deletes `overrides[id]`; otherwise sets `overrides[id] = keys`. If `replaceConflictId` is provided (and customizable), sets `overrides[replaceConflictId] = null`.
  - `resetShortcutOverride(id, isMac)`: removes `overrides[id]` so `id` returns to its default, AND if another customizable shortcut currently has a custom override equal to `id`'s default chord, sets that other shortcut to `null` so resetting can never create a duplicate effective chord.
  - `resetAllShortcutOverrides()`: resets `shortcutOverrides` to `{}`.
- Persistence: `persistedShortcuts` via `persistedKeys(["shortcutOverrides"])` spread into `persistedUiState` in `src/store/ui.ts`; sanitized on hydration via `sanitizeShortcutOverrides(saved.shortcutOverrides)` in `merge`.
- Sanitizer rules: reject non-objects, unknown IDs, non-customizable IDs, malformed key objects (invalid or unsupported `KeyboardEvent.code` per `isValidKeyCode`, non-boolean modifiers, reserved `Tab`/`Shift+Tab`, or modifier-only codes), redundant overrides that equal the platform default, and duplicate effective chords (first valid entry wins, subsequent colliding entries drop back to default — or if a custom entry collides with a fixed shortcut or an untouched default, drop the invalid custom entry).
- Contextual handler alignment: `ChangedFileList` (`FileListNav`), `historyKeyboardNav` (`GraphNav`), `CommitRow`, `StashRow`, and `CombinedRefPill` (`GraphSelect` including `Enter`/`NumpadEnter`/`Space`, `GraphSelectAdditive`) match keydowns through shared `matchesContextualEvent` and `normalizePhysicalCode`. Keypad digits with Num Lock off (e.g. `Numpad8`/`Numpad2` reporting `ArrowUp`/`ArrowDown`) normalize to their navigation code across recording, conflict detection, contextual views, and dispatch, while numeric keypad bindings (`key: "8"`/`"2"` with Num Lock on) remain distinct and usable globally.

### 5. Dispatcher & terminal-safety guard (`src/components/chrome/useShortcuts.ts` + `src/features/terminal/panes/useTerminalPanes.ts`)
- Read `const overrides = useUi.getState().shortcutOverrides` inside `onKey` and pass it to `matchesEvent(shortcut, event, isMac, overrides)`.
- Share `isTerminalSafeBinding(shortcut, effectiveKeys, isMac, eventKey)` and `matchTerminalSafeShortcut(event, isMac, overrides)` from `src/lib/shortcuts/overrides.ts` between `useShortcutDispatch` and xterm's `term.attachCustomKeyEventHandler`:
  - On macOS, `TERMINAL_SAFE_SHORTCUT_IDS` bindings using `mod` (`⌘`) stay active in the terminal; bare keys and `Alt`-only chords stay with the terminal.
  - On Windows/Linux, `ToggleTerminal` defaults to `Ctrl+Shift+T` (preserving Bash `Ctrl+T` `transpose-chars`). `TERMINAL_SAFE_SHORTCUT_IDS` keep built-in tab-switching defaults (`Ctrl+1..9`, `Ctrl+PageUp/Down`) plus C0-free `Ctrl+Shift` chords (including `Ctrl+Shift+T`) active in the terminal, while plain `Ctrl+<letter>` (such as `Ctrl+C` or `Ctrl+T`), `Alt+<key>`, `Ctrl+Alt+<key>`, non-US layout chords producing `_` (C0 US) or `@` (C0 NUL), and bare keys stay with xterm/PTY.
  - `term.attachCustomKeyEventHandler` returns `false` only when `matchTerminalSafeShortcut` matches, no overlay is open, AND GitLane can actually execute the matched command (e.g. a target repository tab exists and differs from the active tab for `RepoTabByIndex`/`Prev`/`Next`, or a repo is open for `ToggleTerminal`). Otherwise xterm retains the keystroke.
- *Rationale:* Prevents custom terminal-safe bindings like `Ctrl+C` or bare letters from fighting xterm/shell input while ensuring safe terminal-active shortcuts actually reach GitLane instead of being swallowed by xterm.

### 6. UI module decomposition (`src/components/chrome/settings/shortcuts-panel/`)
Expand into a small folder module:
- `ShortcutsPanel.tsx` (~95 lines): Header with conditional "Reset all" button when any override exists, scope groups, and `ShortcutRow` list.
- `ShortcutRow.tsx` (~130 lines): Row display showing label, "Modified" pill when overridden, interactive binding button (or read-only `ShortcutHint` for fixed shortcuts), recording state pill ("Press shortcut…"), "Not set" state for `null` overrides, per-row reset icon button, and inline conflict banner (naming the conflicting shortcut, with "Replace" + "Choose another" for customizable conflicts, or "Choose another" only for fixed conflicts).
- `useShortcutRecorder.ts` (~110 lines): Manages `recordingId` and `pendingConflict`, attaches a window `keydown` listener in capture phase while recording (calling `preventDefault()` + `stopPropagation()` so browser/app controls don't react), wires `useEscapeOwner` so Escape cancels recording/conflict without closing Settings, and handles unmodified `Backspace`/`Delete` to reset to default.

### 7. Hint synchronization & unbound formatting
- `src/components/chrome/overlays/shared.tsx`: Subscribe to `shortcutOverrides` via `useUi((s) => s.shortcutOverrides)` and pass it to `shortcutParts(it.shortcut, isMac, overrides)`. Because `ShortcutHint` already returns `null` when `keys.length === 0`, an unassigned shortcut automatically hides its badge.
- `src/features/terminal/CommitAgentMessagesSettings.tsx`: Subscribe to `shortcutOverrides`, compute `const aiShortcut = formatShortcut(ShortcutId.AiActions, isMac, overrides)`, and use `prompts.aiActionsHint` when non-empty or a new `prompts.aiActionsHintUnbound` string when unassigned (avoiding dangling `"and ."` punctuation).

### 8. Size-ceiling check
- `src/lib/shortcuts/` (split from 323-line monolith): 4 files, each ~60–140 lines.
- `src/store/ui/shortcuts.ts`: ~90 lines; `src/store/ui.ts`: ~345 lines (under 400).
- `src/components/chrome/useShortcuts.ts`: ~296 lines (under 400).
- `src/components/chrome/overlays/shared.tsx`: ~301 lines (under 400).
- `src/components/chrome/settings/shortcuts-panel/`: 3 files, each ~95–130 lines.

## Risks / Trade-offs

- **[Risk] OS or Tauri webview intercepts certain chords before DOM `keydown` (e.g., `⌘Q`, `⌘H`, `Alt+F4`, `Ctrl+W`)** → Mitigation: Recording only commits chords the webview actually delivers to `keydown`, so uncapturable OS-reserved chords cannot be accidentally saved.
- **[Risk] Platform-specific defaults vs. single override map (`mod`)** → Mitigation: Overrides store abstract `mod` (like the registry itself), so a single map works consistently per machine. If a user carries `localStorage` across OSes (rare), `sanitizeShortcutOverrides` validates against the running platform (`isMac`).
- **[Risk] Bare key bound to a `TERMINAL_SAFE` shortcut** → Mitigation: Guarded in `useShortcutDispatch` by requiring `mod` or `alt` while focus is inside `[data-terminal-host]`.
- **[Risk] Locale parity test (`catalogParity.test.ts`) fails if any of the 6 locales misses a new key** → Mitigation: Add every new `settings.json` and `terminal.json` key to all 6 locales (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`) and verify via `bun run test`.
- **[Risk] `ui.test.ts` asserts exact sorted keys of `persistedUiState`** → Mitigation: Update the persisted-keys snapshot test in `src/store/ui.test.ts` and add dedicated hydration/sanitization tests.
