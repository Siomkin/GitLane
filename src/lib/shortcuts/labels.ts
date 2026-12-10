import { keysFor, type ShortcutOverrides } from "./overrides";
import { shortcutById, type Shortcut, type ShortcutId, type ShortcutKeys } from "./registry";

const KEY_LABELS: Record<string, string> = {
  Enter: "↵",
  Escape: "Esc",
  Space: "Space",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Del",
  Insert: "Ins",
  Home: "Home",
  End: "End",
  PageUp: "PgUp",
  PageDown: "PgDn",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  IntlBackslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  F1: "F1",
  F2: "F2",
  F3: "F3",
  F4: "F4",
  F5: "F5",
  F6: "F6",
  F7: "F7",
  F8: "F8",
  F9: "F9",
  F10: "F10",
  F11: "F11",
  F12: "F12",
  NumpadEnter: "Num↵",
  NumpadAdd: "Num+",
  NumpadSubtract: "Num-",
  NumpadMultiply: "Num*",
  NumpadDivide: "Num/",
  NumpadDecimal: "Num.",
};

export function keyLabel(keys: ShortcutKeys): string {
  if (keys.label) return keys.label;
  const code = Array.isArray(keys.code) ? keys.code[0] : keys.code;
  return KEY_LABELS[code] ?? code.replace(/^(Key|Digit)/, "").replace(/^Numpad(\d)$/, "Num$1");
}

/** Each key in `keys` as its own token: `["⌘", "⇧", "P"]` on macOS,
 *  `["Ctrl", "Shift", "P"]` elsewhere. Empty when `keys` is `null`. */
export function keysParts(keys: ShortcutKeys | null, isMac: boolean): string[] {
  if (!keys) return [];
  return [
    keys.mod && (isMac ? "⌘" : "Ctrl"),
    keys.shift && (isMac ? "⇧" : "Shift"),
    keys.alt && (isMac ? "⌥" : "Alt"),
    keyLabel(keys),
  ].filter((part): part is string => Boolean(part));
}

/** Format a `ShortcutKeys` binding the way its platform writes it. */
export function formatKeys(keys: ShortcutKeys | null, isMac: boolean): string {
  const parts = keysParts(keys, isMac);
  return isMac ? parts.join("") : parts.join("+");
}

/** Each key in the binding as its own token: `["⌘", "⇧", "P"]` on macOS,
 *  `["Ctrl", "Shift", "P"]` elsewhere. Empty when unavailable or unassigned. */
export function bindingParts(
  shortcut: Shortcut,
  isMac: boolean,
  overrides?: ShortcutOverrides,
): string[] {
  return keysParts(keysFor(shortcut, isMac, overrides), isMac);
}

/** The shortcut written the way its platform writes it: `⌘⇧P` on macOS,
 *  `Ctrl+Shift+P` on Windows/Linux. Empty when unavailable or unassigned. */
export function formatBinding(
  shortcut: Shortcut,
  isMac: boolean,
  overrides?: ShortcutOverrides,
): string {
  return formatKeys(keysFor(shortcut, isMac, overrides), isMac);
}

/** `bindingParts` looked up by id, so a menu can pass `ShortcutId` and stay
 *  platform-correct without formatting at the call site. */
export function shortcutParts(
  id: ShortcutId,
  isMac: boolean,
  overrides?: ShortcutOverrides,
): string[] {
  return bindingParts(shortcutById(id), isMac, overrides);
}

export function formatShortcut(
  id: ShortcutId,
  isMac: boolean,
  overrides?: ShortcutOverrides,
): string {
  return formatBinding(shortcutById(id), isMac, overrides);
}
