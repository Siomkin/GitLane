// Physical `KeyboardEvent.code` validation and reserved focus-navigation keys.
// Code set follows the W3C UI Events KeyboardEvent `code` Values specification
// (non-modifier writing-system, functional, international/IME, control-pad,
// arrow-pad, numpad, function, and media/application keys).

import type { CustomShortcutKeys } from "./overrides";

/** Standard W3C UI Events non-modifier `KeyboardEvent.code` patterns. */
const VALID_CODE_PATTERN =
  /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|F([1-9]|1[0-9]|2[0-4])|Lang[1-5])$/;

/** Standard W3C UI Events non-modifier named `KeyboardEvent.code` values. */
const VALID_NAMED_CODES = new Set([
  // Writing-system keys
  "Backquote",
  "Backslash",
  "BracketLeft",
  "BracketRight",
  "Comma",
  "Equal",
  "IntlBackslash",
  "IntlRo",
  "IntlYen",
  "Minus",
  "Period",
  "Quote",
  "Semicolon",
  "Slash",
  // Functional & international/IME keys (non-modifier)
  "Backspace",
  "ContextMenu",
  "Convert",
  "Enter",
  "KanaMode",
  "NonConvert",
  "Space",
  "Tab",
  // Control pad & arrow pad
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "Delete",
  "End",
  "Help",
  "Home",
  "Insert",
  "PageDown",
  "PageUp",
  // Numpad
  "NumLock",
  "NumpadAdd",
  "NumpadBackspace",
  "NumpadClear",
  "NumpadClearEntry",
  "NumpadComma",
  "NumpadDecimal",
  "NumpadDivide",
  "NumpadEnter",
  "NumpadEqual",
  "NumpadHash",
  "NumpadMemoryAdd",
  "NumpadMemoryClear",
  "NumpadMemoryRecall",
  "NumpadMemoryStore",
  "NumpadMemorySubtract",
  "NumpadMultiply",
  "NumpadParenLeft",
  "NumpadParenRight",
  "NumpadStar",
  "NumpadSubtract",
  // Function & system
  "Escape",
  "Pause",
  "PrintScreen",
  "ScrollLock",
  // Media, browser & legacy application keys
  "Again",
  "AudioVolumeDown",
  "AudioVolumeMute",
  "AudioVolumeUp",
  "BrowserBack",
  "BrowserFavorites",
  "BrowserForward",
  "BrowserHome",
  "BrowserRefresh",
  "BrowserSearch",
  "BrowserStop",
  "Copy",
  "Cut",
  "Eject",
  "Find",
  "LaunchApp1",
  "LaunchApp2",
  "LaunchMail",
  "MediaPlayPause",
  "MediaSelect",
  "MediaStop",
  "MediaTrackNext",
  "MediaTrackPrevious",
  "Open",
  "Paste",
  "Power",
  "Props",
  "Select",
  "Sleep",
  "Undo",
  "WakeUp",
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
