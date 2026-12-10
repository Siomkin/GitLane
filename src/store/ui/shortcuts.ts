// User-defined keyboard shortcut overrides. Global preferences that persist
// across restarts and survive repository switches.

import {
  SHORTCUTS,
  defaultKeysFor,
  isCustomizableShortcut,
  isReservedShortcutKeys,
  isSameShortcutKeys,
  isValidKeyCode,
  shortcutById,
  type CustomShortcutKeys,
  type ShortcutId,
  type ShortcutOverrides,
} from "@/lib/shortcuts";
import { persistedKeys, type SliceSet } from "./slice";

export interface ShortcutsSlice {
  shortcutOverrides: ShortcutOverrides;

  setShortcutOverride: (
    id: ShortcutId,
    keys: CustomShortcutKeys,
    isMac: boolean,
    replaceConflictId?: ShortcutId,
  ) => void;
  resetShortcutOverride: (id: ShortcutId, isMac: boolean) => void;
  resetAllShortcutOverrides: () => void;
}

const PERSISTED = ["shortcutOverrides"] as const;

export const persistedShortcuts = (s: ShortcutsSlice) => persistedKeys(s, PERSISTED);

function normalizeKeys(keys: CustomShortcutKeys): CustomShortcutKeys {
  const normalized: CustomShortcutKeys = { code: keys.code };
  if (keys.mod) normalized.mod = true;
  if (keys.shift) normalized.shift = true;
  if (keys.alt) normalized.alt = true;
  return normalized;
}

export function createShortcutsSlice(set: SliceSet<ShortcutsSlice>): ShortcutsSlice {
  return {
    shortcutOverrides: {},

    setShortcutOverride: (id, keys, isMac, replaceConflictId) =>
      set((s) => {
        const shortcut = shortcutById(id);
        if (!shortcut || !isCustomizableShortcut(shortcut)) return s;

        const next: ShortcutOverrides = { ...s.shortcutOverrides };
        const normalized = normalizeKeys(keys);
        if (!isValidKeyCode(normalized.code) || isReservedShortcutKeys(normalized)) return s;
        if (isSameShortcutKeys(normalized, defaultKeysFor(shortcut, isMac))) {
          delete next[id];
        } else {
          next[id] = normalized;
        }

        if (replaceConflictId && replaceConflictId !== id) {
          const conflict = shortcutById(replaceConflictId);
          if (conflict && isCustomizableShortcut(conflict)) {
            next[replaceConflictId] = null;
          }
        }

        return { shortcutOverrides: next };
      }),

    resetShortcutOverride: (id, isMac) =>
      set((s) => {
        const shortcut = shortcutById(id);
        if (!shortcut || !isCustomizableShortcut(shortcut)) return s;
        if (!Object.prototype.hasOwnProperty.call(s.shortcutOverrides, id)) return s;

        const next: ShortcutOverrides = { ...s.shortcutOverrides };
        delete next[id];

        // If another customizable shortcut currently claims `id`'s default chord,
        // unbind that shortcut so restoring the default never creates duplicates.
        const restoredDefault = defaultKeysFor(shortcut, isMac);
        if (restoredDefault) {
          for (const other of SHORTCUTS) {
            if (other.id === id || !isCustomizableShortcut(other)) continue;
            const otherOverride = next[other.id];
            if (otherOverride && isSameShortcutKeys(otherOverride, restoredDefault)) {
              next[other.id] = null;
            }
          }
        }

        return { shortcutOverrides: next };
      }),

    resetAllShortcutOverrides: () => set({ shortcutOverrides: {} }),
  };
}
