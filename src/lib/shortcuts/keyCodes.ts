// Physical `KeyboardEvent.code` validation and reserved focus-navigation keys.

import type { CustomShortcutKeys } from "./overrides";

/** Standard W3C UI Events non-modifier `KeyboardEvent.code` patterns. */
const VALID_CODE_PATTERN =
  /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|F([1-9]|1[0-9]|2[0-4]))$/;

/** Standard W3C UI Events non-modifier named `KeyboardEvent.code` values. */
const VALID_NAMED_CODES = new Set([
  "Backquote",
  "Minus",
  "Equal",
  "BracketLeft",
  "BracketRight",
  "Backslash",
  "IntlBackslash",
  "IntlRo",
  "IntlYen",
  "Semicolon",
  "Quote",
  "Comma",
  "Period",
  "Slash",
  "Enter",
  "Space",
  "Tab",
  "Backspace",
  "Delete",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Escape",
  "ContextMenu",
  "Help",
  "PrintScreen",
  "ScrollLock",
  "Pause",
  "NumpadAdd",
  "NumpadSubtract",
  "NumpadMultiply",
  "NumpadDivide",
  "NumpadDecimal",
  "NumpadComma",
  "NumpadEqual",
  "NumpadEnter",
  "NumpadParenLeft",
  "NumpadParenRight",
  "NumLock",
  "AudioVolumeUp",
  "AudioVolumeDown",
  "AudioVolumeMute",
  "MediaPlayPause",
  "MediaStop",
  "MediaTrackNext",
  "MediaTrackPrevious",
]);

/** Whether `code` is a valid non-modifier physical `KeyboardEvent.code`. */
export function isValidKeyCode(code: string): boolean {
  return VALID_CODE_PATTERN.test(code) || VALID_NAMED_CODES.has(code);
}

/** Chords reserved for keyboard focus traversal (`Tab` and `Shift+Tab`) that
 *  must never be accepted as global command bindings. */
export function isReservedShortcutKeys(keys: CustomShortcutKeys): boolean {
  return keys.code === "Tab" && !keys.mod && !keys.alt;
}

/** Fallback `KeyboardEvent.key` → `KeyboardEvent.code` map for contextual
 *  navigation/action keys when synthetic test events omit `code`. */
export const CONTEXTUAL_KEY_TO_CODE: Record<string, string> = {
  ArrowUp: "ArrowUp",
  ArrowDown: "ArrowDown",
  ArrowLeft: "ArrowLeft",
  ArrowRight: "ArrowRight",
  Enter: "Enter",
  " ": "Space",
  Escape: "Escape",
};
