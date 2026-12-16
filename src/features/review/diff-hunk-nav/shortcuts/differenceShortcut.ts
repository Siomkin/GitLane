import { isMac } from "@/lib/platform";
import {
  matchesEvent,
  normalizePhysicalCode,
  shortcutById,
  ShortcutId,
  type ShortcutKeys,
} from "@/lib/shortcuts";
import { overlayOpen, useUi } from "@/store/ui";

const DIFFERENCE_NAV = shortcutById(ShortcutId.DifferenceNav);

/** Text fields and the terminal keep their own arrow keys. */
export function ownsArrowKeys(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("input, textarea, select, [contenteditable], [data-terminal-host]") !== null
  );
}

/** Whether a window keydown event is eligible for contextual diff navigation
 * (not already prevented, not owned by a text field/terminal, and no store
 * overlay or aria-modal dialog is currently open). */
export function canHandleDifferenceShortcut(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || ownsArrowKeys(event.target)) return false;
  if (overlayOpen(useUi.getState())) return false;
  if (document.querySelector('[role="dialog"][aria-modal="true"]') !== null) return false;
  return true;
}

/** Return `-1` (previous) or `1` (next) if `event` matches the registered
 * `DifferenceNav` shortcut, normalizing Num Lock-off keypad arrow keys;
 * otherwise `null`. */
export function matchDifferenceNavDirection(event: KeyboardEvent): 1 | -1 | null {
  if (!matchesEvent(DIFFERENCE_NAV, event, isMac)) return null;
  return normalizePhysicalCode(event) === "ArrowUp" ? -1 : 1;
}

/** Derive the single-direction `ShortcutKeys` for Previous (`-1`) or Next (`1`)
 * from the central `ShortcutId.DifferenceNav` registry entry. */
export function differenceNavStepKeys(step: 1 | -1): ShortcutKeys {
  const { code, label: _label, ...modifiers } = DIFFERENCE_NAV.keys;
  const codes = Array.isArray(code) ? code : [code];
  return {
    ...modifiers,
    code: step === -1 ? (codes[0] ?? "ArrowUp") : (codes[1] ?? codes[0] ?? "ArrowDown"),
  };
}
