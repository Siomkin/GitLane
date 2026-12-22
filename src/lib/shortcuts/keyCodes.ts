// `KeyboardEvent.code` validation, layout-aware key resolution, and reserved
// focus-navigation keys.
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

/** Keys that type a character other than a digit, so their label depends on the
 *  keyboard layout. The digit row keeps its position: AZERTY types `&é"` there,
 *  and ⌘1…⌘9 must keep working. */
const LAYOUT_DEPENDENT_CODE_RE =
  /^(Key[A-Z]|Backquote|Backslash|Bracket(Left|Right)|Comma|Equal|Intl(Backslash|Ro|Yen)|Minus|Period|Quote|Semicolon|Slash)$/;

const PUNCTUATION_KEY_TO_CODE: Record<string, string> = {
  ",": "Comma",
  ".": "Period",
  "/": "Slash",
  ";": "Semicolon",
  "'": "Quote",
  "[": "BracketLeft",
  "]": "BracketRight",
  "\\": "Backslash",
  "-": "Minus",
  "=": "Equal",
  "`": "Backquote",
};

/** The code a keyboard event is matched, recorded and stored by: the key's
 *  printed character, named by its US `KeyboardEvent.code`. On AZERTY the key
 *  labelled Z is `KeyZ` even though it sits at the `KeyW` position, so what
 *  Settings shows is what the user presses.
 *
 *  The position decides only when the layout types no Latin character there
 *  (Cyrillic, dead keys, accented letters). Option replaces the character on
 *  macOS (Option+F types "ƒ"), but `keyCode` still names the letter.
 *
 *  Num-Lock-off keypad digits report navigation keys (`ArrowUp`, `Home`, …) as
 *  `key` while keeping `Numpad8` as `code`; those resolve to the navigation key. */
export function keyCodeOf(event: {
  code: string;
  key?: string;
  keyCode?: number;
  altKey?: boolean;
}): string {
  const { code, key = "", keyCode = 0 } = event;
  if (NUMPAD_DIGIT_OR_DECIMAL_RE.test(code) && NUMPAD_NAV_KEY_TO_CODE[key]) {
    return NUMPAD_NAV_KEY_TO_CODE[key];
  }
  if (!LAYOUT_DEPENDENT_CODE_RE.test(code)) return code;
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  if (event.altKey && keyCode >= 65 && keyCode <= 90) return `Key${String.fromCharCode(keyCode)}`;
  if (PUNCTUATION_KEY_TO_CODE[key]) return PUNCTUATION_KEY_TO_CODE[key];
  // A symbol typed at a letter's US position (AZERTY `?`) is not that letter.
  if (code.startsWith("Key") && /^[!-~]$/.test(key)) return "";
  return code;
}
