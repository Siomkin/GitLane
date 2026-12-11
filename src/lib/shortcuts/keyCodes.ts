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

/** Non-numeric navigation/editing keys emitted by numeric keypad digits/decimal
 *  when Num Lock is off (e.g. `Numpad8` → `ArrowUp`, `Numpad2` → `ArrowDown`). */
const NUMPAD_NAV_KEY_TO_CODE: Record<string, string> = {
  ArrowUp: "ArrowUp",
  ArrowDown: "ArrowDown",
  ArrowLeft: "ArrowLeft",
  ArrowRight: "ArrowRight",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Insert: "Insert",
  Delete: "Delete",
};

const NUMPAD_DIGIT_OR_DECIMAL_RE = /^Numpad([0-9]|Decimal)$/;

/** Resolve the effective physical code for a keyboard event. When Num Lock is
 *  off, keypad digits/decimal report navigation keys (`ArrowUp`, `ArrowDown`,
 *  `Home`, `PageUp`, …) as `key` while keeping `Numpad8`/`Numpad2` as `code`.
 *  Normalizing those Num-Lock-off events to their navigation code keeps keypad
 *  navigation, conflict detection, and dispatch aligned while preserving
 *  numeric `Numpad0`–`Numpad9` bindings when Num Lock is on. */
export function normalizePhysicalCode(event: { code: string; key?: string }): string {
  if (!event.code) return "";
  if (
    NUMPAD_DIGIT_OR_DECIMAL_RE.test(event.code) &&
    event.key &&
    NUMPAD_NAV_KEY_TO_CODE[event.key]
  ) {
    return NUMPAD_NAV_KEY_TO_CODE[event.key];
  }
  return event.code;
}
