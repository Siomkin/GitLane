import { isMac as defaultIsMac } from "@/lib/platform";
import {
  CONTEXTUAL_KEY_TO_CODE,
  isReservedShortcutKeys,
  isValidKeyCode,
  normalizePhysicalCode,
} from "./keyCodes";
import {
  SHORTCUTS,
  ShortcutId,
  isCustomizableShortcut,
  shortcutById,
  type Shortcut,
  type ShortcutKeys,
} from "./registry";

/** A single-key user override using platform-abstract `mod` semantics and
 *  physical `KeyboardEvent.code`. */
export interface CustomShortcutKeys {
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
  code: string;
}

/** Sparse per-shortcut override map persisted in `gitlane.ui`.
 *  - absent key → registry default
 *  - `CustomShortcutKeys` → custom binding
 *  - `null` → explicitly unassigned (e.g. displaced by a conflict replacement) */
export type ShortcutOverrides = Partial<Record<ShortcutId, CustomShortcutKeys | null>>;

export interface ShortcutConflict {
  shortcut: Shortcut;
  replaceable: boolean;
}

/** The built-in platform default binding (ignoring user overrides), or `null`
 *  when the shortcut is not offered on that platform. */
export function defaultKeysFor(shortcut: Shortcut, isMac: boolean): ShortcutKeys | null {
  if (isMac) return shortcut.keys;
  return shortcut.nonMacKeys === undefined ? shortcut.keys : shortcut.nonMacKeys;
}

/** The effective binding in force on this platform after applying user overrides,
 *  or `null` when unavailable on the platform or explicitly unassigned. */
export function keysFor(
  shortcut: Shortcut,
  isMac: boolean,
  overrides?: ShortcutOverrides,
): ShortcutKeys | null {
  const fallback = defaultKeysFor(shortcut, isMac);
  if (!fallback) return null;
  if (
    overrides &&
    isCustomizableShortcut(shortcut) &&
    Object.prototype.hasOwnProperty.call(overrides, shortcut.id)
  ) {
    const override = overrides[shortcut.id];
    if (override === null) return null;
    if (override !== undefined) return override;
  }
  return fallback;
}

/** The parts of a `KeyboardEvent` matching needs — so the matcher stays pure
 *  and testable without a DOM. */
export interface KeyChord {
  code: string;
  key?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export function matchesEvent(
  shortcut: Shortcut,
  event: KeyChord,
  isMac: boolean,
  overrides?: ShortcutOverrides,
): boolean {
  const keys = keysFor(shortcut, isMac, overrides);
  if (!keys) return false;
  const code = normalizePhysicalCode(event);
  if (!code) return false;
  const codes = Array.isArray(keys.code) ? keys.code : [keys.code];
  if (!codes.includes(code)) return false;
  // Exact modifier discipline: the *other* primary modifier disqualifies, so
  // Ctrl+1 on macOS never triggers a ⌘1 binding (and vice versa).
  const mod = isMac ? event.metaKey : event.ctrlKey;
  const otherMod = isMac ? event.ctrlKey : event.metaKey;
  return (
    mod === !!keys.mod &&
    !otherMod &&
    (keys.optionalShift || event.shiftKey === !!keys.shift) &&
    event.altKey === !!keys.alt
  );
}

/** Match a contextual shortcut against a DOM keyboard event, normalizing
 *  Num-Lock-off keypad navigation keys and falling back to `event.key` when a
 *  synthetic test event omits `event.code`. Shares the exact modifier rules
 *  used by conflict detection so focused views never intercept chords Settings
 *  accepts. */
export function matchesContextualEvent(
  shortcut: Shortcut,
  event: KeyChord,
  isMac: boolean,
): boolean {
  const code =
    normalizePhysicalCode(event) || (event.key ? (CONTEXTUAL_KEY_TO_CODE[event.key] ?? "") : "");
  if (!code) return false;
  return matchesEvent(shortcut, { ...event, code }, isMac);
}

/** Shortcuts permitted to run while the integrated terminal has focus. */
export const TERMINAL_SAFE_SHORTCUT_IDS: readonly ShortcutId[] = [
  ShortcutId.RepoTabByIndex,
  ShortcutId.RepoTabPrev,
  ShortcutId.RepoTabNext,
  ShortcutId.ToggleTerminal,
];

/** Custom Ctrl+Shift codes on Windows/Linux that xterm does not map to C0
 *  control sequences, CSI escape sequences, or scrollback actions. */
const TERMINAL_SAFE_CTRL_SHIFT_CODE_RE =
  /^(Key[A-Z]|Digit[013-9]|BracketLeft|BracketRight|Comma|Period|Slash|Semicolon|Quote|Backquote|Equal|Backslash|IntlBackslash)$/;

/** Convert a DOM `KeyboardEvent` (or `KeyChord`) into a normalized custom chord.
 *  Returns `null` for modifier-only keys, missing codes, reserved focus keys
 *  (`Tab` / `Shift+Tab`), or chords using the non-primary modifier (`Ctrl` on
 *  macOS, `Meta` on Windows/Linux). */
export function chordFromKeyboardEvent(event: KeyChord, isMac: boolean): CustomShortcutKeys | null {
  const code = normalizePhysicalCode(event);
  if (!code || !isValidKeyCode(code)) return null;
  const mod = isMac ? event.metaKey : event.ctrlKey;
  const otherMod = isMac ? event.ctrlKey : event.metaKey;
  if (otherMod) return null;
  const keys: CustomShortcutKeys = { code };
  if (mod) keys.mod = true;
  if (event.shiftKey) keys.shift = true;
  if (event.altKey) keys.alt = true;
  if (isReservedShortcutKeys(keys)) return null;
  return keys;
}

/** Whether `shortcut` with its effective binding `keys` may fire while the
 *  integrated terminal has focus without stealing shell/PTY input. Pass the
 *  event's produced `eventKey` so non-US layouts where a Ctrl+Shift chord
 *  produces `_` (C0 US) or `@` (C0 NUL) stay with xterm/PTY. */
export function isTerminalSafeBinding(
  shortcut: Shortcut,
  keys: ShortcutKeys | null,
  isMac: boolean,
  eventKey?: string,
): boolean {
  if (!keys || !TERMINAL_SAFE_SHORTCUT_IDS.includes(shortcut.id)) return false;
  if (isMac) return Boolean(keys.mod);
  if (eventKey === "_" || eventKey === "@") return false;
  // Built-in Windows/Linux tab-switching defaults (Ctrl+1…9, Ctrl+PgUp/PgDn)
  // are allowed with terminal focus when a target tab exists; ToggleTerminal
  // uses Ctrl+Shift+T on Windows/Linux so plain Ctrl+T stays with the shell.
  if (
    shortcut.id !== ShortcutId.ToggleTerminal &&
    isSameShortcutKeys(keys, defaultKeysFor(shortcut, false))
  ) {
    return true;
  }
  if (typeof keys.code !== "string") return false;
  return (
    Boolean(keys.mod) &&
    Boolean(keys.shift) &&
    !keys.alt &&
    TERMINAL_SAFE_CTRL_SHIFT_CODE_RE.test(keys.code)
  );
}

/** Return the `ShortcutId` of the terminal-safe shortcut matching `event`, or
 *  `null` if none matches. Shared by xterm's custom key event handler (so
 *  xterm yields only executable terminal-safe chords) and tests. */
export function matchTerminalSafeShortcut(
  event: KeyChord,
  isMac: boolean,
  overrides?: ShortcutOverrides,
): ShortcutId | null {
  for (const shortcut of SHORTCUTS) {
    const effective = keysFor(shortcut, isMac, overrides);
    if (!isTerminalSafeBinding(shortcut, effective, isMac, event.key)) continue;
    if (matchesEvent(shortcut, event, isMac, overrides)) return shortcut.id;
  }
  return null;
}

/** Whether `event` matches any shortcut allowed to run while the integrated
 *  terminal has focus. */
export function matchesTerminalSafeShortcut(
  event: KeyChord,
  isMac: boolean,
  overrides?: ShortcutOverrides,
): boolean {
  return matchTerminalSafeShortcut(event, isMac, overrides) !== null;
}

export function isSameShortcutKeys(a: ShortcutKeys | null, b: ShortcutKeys | null): boolean {
  if (a === null || b === null) return a === b;
  if (!!a.mod !== !!b.mod || !!a.shift !== !!b.shift || !!a.alt !== !!b.alt) return false;
  if (Array.isArray(a.code) !== Array.isArray(b.code)) return false;
  if (Array.isArray(a.code) && Array.isArray(b.code)) {
    return a.code.length === b.code.length && a.code.every((code, idx) => code === b.code[idx]);
  }
  return a.code === b.code;
}

function chordMatchesBinding(candidate: CustomShortcutKeys, binding: ShortcutKeys): boolean {
  if (!!binding.mod !== !!candidate.mod || !!binding.alt !== !!candidate.alt) {
    return false;
  }
  if (!binding.optionalShift && !!binding.shift !== !!candidate.shift) {
    return false;
  }
  return Array.isArray(binding.code)
    ? binding.code.includes(candidate.code)
    : binding.code === candidate.code;
}

/** Find another shortcut whose effective binding matches `candidate`.
 *  Fixed (non-customizable) conflicts take precedence over customizable ones so
 *  a user cannot overwrite a chord owned by a fixed shortcut. A fixed shortcut
 *  that already shares `targetId`'s own built-in default (e.g. `Review` and
 *  `SubmitForm` both defaulting to ⌘Enter) does not block restoring `targetId`
 *  to its own default. */
export function findShortcutConflict(
  targetId: ShortcutId,
  candidate: CustomShortcutKeys,
  isMac: boolean,
  overrides: ShortcutOverrides = {},
): ShortcutConflict | null {
  const target = shortcutById(targetId);
  const targetDefault = defaultKeysFor(target, isMac);
  const restoringOwnDefault = isSameShortcutKeys(candidate, targetDefault);

  let customizableConflict: ShortcutConflict | null = null;
  for (const other of SHORTCUTS) {
    if (other.id === targetId) continue;
    const effective = keysFor(other, isMac, overrides);
    if (!effective || !chordMatchesBinding(candidate, effective)) continue;

    const replaceable = isCustomizableShortcut(other);
    if (!replaceable) {
      if (restoringOwnDefault) continue;
      return { shortcut: other, replaceable: false };
    }
    if (!customizableConflict) {
      customizableConflict = { shortcut: other, replaceable: true };
    }
  }
  return customizableConflict;
}

function keySignatures(keys: ShortcutKeys): string[] {
  const codes = Array.isArray(keys.code) ? keys.code : [keys.code];
  const shiftVariants = keys.optionalShift ? [0, 1] : [keys.shift ? 1 : 0];
  const modBit = keys.mod ? 1 : 0;
  const altBit = keys.alt ? 1 : 0;
  const out: string[] = [];
  for (const code of codes) {
    for (const shiftBit of shiftVariants) {
      out.push(`${code}|${modBit}|${shiftBit}|${altBit}`);
    }
  }
  return out;
}

function normalizeRawKeys(raw: unknown): CustomShortcutKeys | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.code !== "string" || !isValidKeyCode(obj.code)) {
    return null;
  }
  if (obj.mod !== undefined && typeof obj.mod !== "boolean") return null;
  if (obj.shift !== undefined && typeof obj.shift !== "boolean") return null;
  if (obj.alt !== undefined && typeof obj.alt !== "boolean") return null;

  const keys: CustomShortcutKeys = { code: obj.code };
  if (obj.mod) keys.mod = true;
  if (obj.shift) keys.shift = true;
  if (obj.alt) keys.alt = true;
  if (isReservedShortcutKeys(keys)) return null;
  return keys;
}

/** Defensively sanitize persisted shortcut overrides on store hydration.
 *  Drops unknown IDs, non-customizable IDs, malformed key objects, redundant
 *  overrides equal to the platform default, and any custom binding colliding
 *  with a fixed shortcut, an untouched default, or an earlier valid override. */
export function sanitizeShortcutOverrides(
  raw: unknown,
  isMac: boolean = defaultIsMac,
): ShortcutOverrides {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};

  const fixedSignatures = new Set<string>();
  const shortcutMap = new Map<string, Shortcut>();
  for (const s of SHORTCUTS) {
    shortcutMap.set(s.id, s);
    if (!isCustomizableShortcut(s)) {
      const def = defaultKeysFor(s, isMac);
      if (def) {
        for (const sig of keySignatures(def)) fixedSignatures.add(sig);
      }
    }
  }

  const candidate: ShortcutOverrides = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const shortcut = shortcutMap.get(id);
    if (!shortcut || !isCustomizableShortcut(shortcut)) continue;
    const def = defaultKeysFor(shortcut, isMac);
    if (!def) continue;

    if (value === null) {
      candidate[shortcut.id] = null;
      continue;
    }

    const normalized = normalizeRawKeys(value);
    if (!normalized) continue;
    if (isSameShortcutKeys(normalized, def)) continue;
    if (keySignatures(normalized).some((sig) => fixedSignatures.has(sig))) continue;
    candidate[shortcut.id] = normalized;
  }

  // Iteratively drop custom entries that collide with an untouched default or
  // an earlier valid custom entry until the effective map is conflict-free.
  let changed = true;
  while (changed) {
    changed = false;
    const untouchedDefaults = new Set<string>();
    for (const s of SHORTCUTS) {
      if (!isCustomizableShortcut(s)) continue;
      if (Object.prototype.hasOwnProperty.call(candidate, s.id)) continue;
      const def = defaultKeysFor(s, isMac);
      if (def) {
        for (const sig of keySignatures(def)) untouchedDefaults.add(sig);
      }
    }

    const claimedCustom = new Set<string>();
    for (const id of Object.keys(candidate) as ShortcutId[]) {
      const val = candidate[id];
      if (val === null || val === undefined) continue;
      const sig = keySignatures(val)[0];
      if (untouchedDefaults.has(sig) || claimedCustom.has(sig)) {
        delete candidate[id];
        changed = true;
      } else {
        claimedCustom.add(sig);
      }
    }
  }

  return candidate;
}
