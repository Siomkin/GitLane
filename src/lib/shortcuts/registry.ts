// The keyboard-shortcut registry (GL-346): every shortcut the app supports,
// declared once as data. The dispatcher (`useShortcuts`) matches events against
// it and the Settings → Shortcuts panel renders it, so the listing can never
// drift from the behaviour.
//
// Bindings use an abstract `mod` modifier that resolves to ⌘ on macOS and Ctrl
// elsewhere. `code` names a key by its US `KeyboardEvent.code`, but matching goes
// by the printed character (`keyCodeOf`), so `KeyZ` is the key labelled Z on every
// Latin layout.

import { getActiveLocale, i18n, type SupportedLocale } from "@/lib/i18n";

export const ShortcutScope = {
  Global: "Global",
  History: "History",
  Changes: "Changes",
  Editor: "Editor",
  Dialogs: "Dialogs",
} as const;
export type ShortcutScope = (typeof ShortcutScope)[keyof typeof ShortcutScope];

/** Global shortcuts run through the dispatcher; contextual ones stay owned by
 *  the focused component (dialogs, forms, the editor) and are declared here
 *  only so the Settings panel can list them. */
export const ShortcutKind = {
  Global: "global",
  Contextual: "contextual",
} as const;
export type ShortcutKind = (typeof ShortcutKind)[keyof typeof ShortcutKind];

export const ShortcutId = {
  OpenNavigator: "openNavigator",
  RepoTabByIndex: "repoTabByIndex",
  RepoTabPrev: "repoTabPrev",
  RepoTabNext: "repoTabNext",
  ViewCommits: "viewCommits",
  ViewPulls: "viewPulls",
  OpenSettings: "openSettings",
  ToggleTerminal: "toggleTerminal",
  HistorySearch: "historySearch",
  Review: "review",
  AiActions: "aiActions",
  Push: "push",
  Pull: "pull",
  NewBranch: "newBranch",
  Stash: "stash",
  MergeBack: "mergeBack",
  MergeForward: "mergeForward",
  BackToGraph: "backToGraph",
  GraphNav: "graphNav",
  GraphSelect: "graphSelect",
  GraphSelectAdditive: "graphSelectAdditive",
  FileListNav: "fileListNav",
  DifferenceNav: "differenceNav",
  DiffFileNav: "diffFileNav",
  EditorSave: "editorSave",
  SubmitForm: "submitForm",
  Dismiss: "dismiss",
} as const;
export type ShortcutId = (typeof ShortcutId)[keyof typeof ShortcutId];

export interface ShortcutKeys {
  /** The primary modifier: ⌘ on macOS, Ctrl on Windows/Linux. */
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** Contextual bindings where Shift extends the same action (e.g. `↑ ↓`,
   *  `↵ / Space`, `⌘Space` in the commit graph) claim both unshifted and
   *  Shift-modified variants in matching, conflict detection, and sanitization. */
  optionalShift?: boolean;
  /** One `KeyboardEvent.code`, or several when one row covers a range (⌘1…⌘9). */
  code: string | string[];
  /** Key label for the Settings panel when `code` alone doesn't read well. */
  label?: string;
}

export interface Shortcut {
  id: ShortcutId;
  keys: ShortcutKeys;
  /** Windows/Linux binding when the macOS one collides there; `null` means the
   *  shortcut is not offered off macOS. */
  nonMacKeys?: ShortcutKeys | null;
  scope: ShortcutScope;
  kind: ShortcutKind;
}

const DIGIT_CODES = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9"];

export const SHORTCUTS: Shortcut[] = [
  {
    id: ShortcutId.RepoTabByIndex,
    keys: { mod: true, code: DIGIT_CODES, label: "1…9" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.RepoTabPrev,
    keys: { mod: true, shift: true, code: "BracketLeft" },
    // Ctrl+Shift+[ is unreliable across Windows/Linux layouts; the browser-tab
    // idiom there is Ctrl+PgUp/PgDn.
    nonMacKeys: { mod: true, code: "PageUp" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.RepoTabNext,
    keys: { mod: true, shift: true, code: "BracketRight" },
    nonMacKeys: { mod: true, code: "PageDown" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.ViewCommits,
    keys: { mod: true, shift: true, code: "Digit1" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.ViewPulls,
    keys: { mod: true, shift: true, code: "Digit2" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.OpenNavigator,
    keys: { mod: true, alt: true, code: "KeyF" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.OpenSettings,
    keys: { mod: true, code: "Comma" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.ToggleTerminal,
    keys: { mod: true, code: "KeyT" },
    // Ctrl+T is Bash/readline transpose-chars inside a focused PTY on
    // Windows/Linux; Ctrl+Shift+T stays out of shell control space so toggling
    // works both outside and inside xterm without taking over Ctrl+T.
    nonMacKeys: { mod: true, shift: true, code: "KeyT" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.HistorySearch,
    keys: { mod: true, code: "KeyF" },
    scope: ShortcutScope.History,
    kind: ShortcutKind.Contextual,
  },
  {
    id: ShortcutId.Review,
    keys: { mod: true, code: "Enter" },
    scope: ShortcutScope.Changes,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.AiActions,
    keys: { mod: true, shift: true, code: "KeyA" },
    scope: ShortcutScope.History,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.Push,
    keys: { mod: true, shift: true, code: "KeyP" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.Pull,
    keys: { mod: true, shift: true, code: "KeyL" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.NewBranch,
    keys: { mod: true, code: "KeyB" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.Stash,
    keys: { mod: true, shift: true, code: "KeyS" },
    scope: ShortcutScope.Changes,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.MergeBack,
    keys: { mod: true, code: "KeyZ" },
    scope: ShortcutScope.History,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.MergeForward,
    keys: { mod: true, shift: true, code: "KeyZ" },
    scope: ShortcutScope.History,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.BackToGraph,
    keys: { code: "Home" },
    scope: ShortcutScope.Global,
    kind: ShortcutKind.Global,
  },
  {
    id: ShortcutId.GraphNav,
    keys: { code: ["ArrowUp", "ArrowDown"], optionalShift: true, label: "↑ ↓" },
    scope: ShortcutScope.History,
    kind: ShortcutKind.Contextual,
  },
  {
    id: ShortcutId.GraphSelect,
    keys: { code: ["Enter", "NumpadEnter", "Space"], optionalShift: true, label: "↵ / Space" },
    scope: ShortcutScope.History,
    kind: ShortcutKind.Contextual,
  },
  {
    id: ShortcutId.GraphSelectAdditive,
    keys: { mod: true, code: "Space", optionalShift: true },
    scope: ShortcutScope.History,
    kind: ShortcutKind.Contextual,
  },
  {
    id: ShortcutId.FileListNav,
    keys: { code: ["ArrowUp", "ArrowDown"], label: "↑ ↓" },
    scope: ShortcutScope.Changes,
    kind: ShortcutKind.Contextual,
  },
  {
    id: ShortcutId.DifferenceNav,
    keys: { alt: true, code: ["ArrowUp", "ArrowDown"], label: "↑ ↓" },
    scope: ShortcutScope.Changes,
    kind: ShortcutKind.Contextual,
  },
  {
    id: ShortcutId.DiffFileNav,
    keys: { alt: true, code: ["ArrowLeft", "ArrowRight"], label: "← →" },
    scope: ShortcutScope.Changes,
    kind: ShortcutKind.Contextual,
  },
  {
    id: ShortcutId.EditorSave,
    keys: { mod: true, code: "KeyS" },
    scope: ShortcutScope.Editor,
    kind: ShortcutKind.Contextual,
  },
  {
    id: ShortcutId.SubmitForm,
    keys: { mod: true, code: "Enter" },
    scope: ShortcutScope.Dialogs,
    kind: ShortcutKind.Contextual,
  },
  {
    id: ShortcutId.Dismiss,
    keys: { code: "Escape" },
    scope: ShortcutScope.Dialogs,
    kind: ShortcutKind.Contextual,
  },
];

export function shortcutById(id: ShortcutId): Shortcut {
  return SHORTCUTS.find((s) => s.id === id)!;
}

/** Whether a shortcut may be rebound or unbound by the user in Settings.
 *  Selects all single-chord global commands and excludes multi-key ranges
 *  (e.g. tab 1…9) and contextual editor/dialog/navigation shortcuts. */
export function isCustomizableShortcut(shortcut: Shortcut): boolean {
  return shortcut.kind === ShortcutKind.Global && typeof shortcut.keys.code === "string";
}

/** Localized description for a shortcut id, resolved dynamically from the active locale. */
export function shortcutDescription(
  id: ShortcutId,
  locale: SupportedLocale = getActiveLocale(),
): string {
  return i18n.t(`settings:shortcuts.items.${id}`, { lng: locale });
}

/** Localized heading label for a shortcut scope, resolved dynamically from the active locale. */
export function shortcutScopeLabel(
  scope: ShortcutScope,
  locale: SupportedLocale = getActiveLocale(),
): string {
  return i18n.t(`settings:shortcuts.scopes.${scope}`, { lng: locale });
}
