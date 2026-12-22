import { afterEach, describe, expect, it } from "vitest";
import { applyLocale, resetToDefaultLocale } from "@/lib/i18n";
import {
  SHORTCUTS,
  ShortcutId,
  ShortcutKind,
  ShortcutScope,
  bindingParts,
  chordFromKeyboardEvent,
  findShortcutConflict,
  formatBinding,
  formatKeys,
  formatShortcut,
  isCustomizableShortcut,
  isReservedShortcutKeys,
  isSameShortcutKeys,
  isTerminalSafeBinding,
  isValidKeyCode,
  keysFor,
  matchTerminalSafeShortcut,
  matchesContextualEvent,
  matchesEvent,
  matchesTerminalSafeShortcut,
  keyCodeOf,
  sanitizeShortcutOverrides,
  shortcutDescription,
  shortcutParts,
  shortcutScopeLabel,
  type CustomShortcutKeys,
  type KeyChord,
  type Shortcut,
  type ShortcutOverrides,
} from "./shortcuts";

afterEach(() => {
  resetToDefaultLocale();
});

const chord = (over: Partial<KeyChord>): KeyChord => ({
  code: "KeyA",
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...over,
});

const byId = (id: string): Shortcut => {
  const found = SHORTCUTS.find((s) => s.id === id);
  if (!found) throw new Error(`no shortcut ${id}`);
  return found;
};

describe("matchesEvent", () => {
  it("resolves mod to Command on macOS and Control elsewhere", () => {
    const settings = byId(ShortcutId.OpenSettings);
    expect(matchesEvent(settings, chord({ code: "Comma", metaKey: true }), true)).toBe(true);
    expect(matchesEvent(settings, chord({ code: "Comma", ctrlKey: true }), false)).toBe(true);
  });

  it("rejects the other primary modifier", () => {
    const settings = byId(ShortcutId.OpenSettings);
    expect(matchesEvent(settings, chord({ code: "Comma", ctrlKey: true }), true)).toBe(false);
    expect(matchesEvent(settings, chord({ code: "Comma", metaKey: true }), false)).toBe(false);
  });

  it("matches any digit in a range binding", () => {
    const tabs = byId(ShortcutId.RepoTabByIndex);
    expect(matchesEvent(tabs, chord({ code: "Digit1", metaKey: true }), true)).toBe(true);
    expect(matchesEvent(tabs, chord({ code: "Digit9", metaKey: true }), true)).toBe(true);
    expect(matchesEvent(tabs, chord({ code: "Digit0", metaKey: true }), true)).toBe(false);
  });

  it("separates a shifted binding from its unshifted neighbour", () => {
    const tabs = byId(ShortcutId.RepoTabByIndex);
    const commits = byId(ShortcutId.ViewCommits);
    const shifted = chord({ code: "Digit1", metaKey: true, shiftKey: true });
    expect(matchesEvent(tabs, shifted, true)).toBe(false);
    expect(matchesEvent(commits, shifted, true)).toBe(true);
    expect(matchesEvent(commits, chord({ code: "Digit1", metaKey: true }), true)).toBe(false);
  });

  it("ignores the character Option replaces", () => {
    // ⌘⌥F produces "ƒ" on macOS; matching on code keeps the binding working.
    const nav = byId(ShortcutId.OpenNavigator);
    expect(matchesEvent(nav, chord({ code: "KeyF", metaKey: true, altKey: true }), true)).toBe(true);
    expect(matchesEvent(nav, chord({ code: "KeyF", metaKey: true }), true)).toBe(false);
  });

  it("applies the Windows/Linux override instead of the macOS binding", () => {
    const next = byId(ShortcutId.RepoTabNext);
    expect(matchesEvent(next, chord({ code: "BracketRight", metaKey: true, shiftKey: true }), true)).toBe(true);
    expect(matchesEvent(next, chord({ code: "BracketRight", ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(matchesEvent(next, chord({ code: "PageDown", ctrlKey: true }), false)).toBe(true);
  });

  it("treats a null override as unavailable on that platform", () => {
    const macOnly: Shortcut = { ...byId(ShortcutId.OpenSettings), nonMacKeys: null };
    expect(keysFor(macOnly, false)).toBeNull();
    expect(matchesEvent(macOnly, chord({ code: "Comma", ctrlKey: true }), false)).toBe(false);
    expect(formatBinding(macOnly, false)).toBe("");
  });
});

describe("formatBinding", () => {
  it("writes glyphs on macOS and words elsewhere", () => {
    expect(formatBinding(byId(ShortcutId.Push), true)).toBe("⌘⇧P");
    expect(formatBinding(byId(ShortcutId.Push), false)).toBe("Ctrl+Shift+P");
    expect(formatBinding(byId(ShortcutId.OpenNavigator), true)).toBe("⌘⌥F");
    expect(formatBinding(byId(ShortcutId.OpenNavigator), false)).toBe("Ctrl+Alt+F");
  });

  it("labels special keys and ranges readably", () => {
    expect(formatBinding(byId(ShortcutId.RepoTabByIndex), true)).toBe("⌘1…9");
    expect(formatBinding(byId(ShortcutId.OpenSettings), true)).toBe("⌘,");
    expect(formatBinding(byId(ShortcutId.Review), false)).toBe("Ctrl+↵");
    expect(formatBinding(byId(ShortcutId.Dismiss), false)).toBe("Esc");
    expect(formatBinding(byId(ShortcutId.RepoTabNext), false)).toBe("Ctrl+PgDn");
  });
});

describe("bindingParts", () => {
  it("splits modifiers from the key so each can be a badge", () => {
    expect(bindingParts(byId(ShortcutId.Push), true)).toEqual(["⌘", "⇧", "P"]);
    expect(bindingParts(byId(ShortcutId.Push), false)).toEqual(["Ctrl", "Shift", "P"]);
    expect(bindingParts(byId(ShortcutId.OpenNavigator), true)).toEqual(["⌘", "⌥", "F"]);
    expect(bindingParts(byId(ShortcutId.OpenNavigator), false)).toEqual(["Ctrl", "Alt", "F"]);
  });

  it("returns nothing when the shortcut is unavailable on that platform", () => {
    const macOnly: Shortcut = { ...byId(ShortcutId.OpenSettings), nonMacKeys: null };
    expect(bindingParts(macOnly, false)).toEqual([]);
  });
});

describe("formatShortcut", () => {
  it("looks up by id so menus never format a binding themselves", () => {
    expect(formatShortcut(ShortcutId.AiActions, true)).toBe("⌘⇧A");
    expect(formatShortcut(ShortcutId.AiActions, false)).toBe("Ctrl+Shift+A");
    expect(shortcutParts(ShortcutId.Stash, false)).toEqual(["Ctrl", "Shift", "S"]);
  });
});

describe("registry", () => {
  it("has no duplicate ids", () => {
    expect(new Set(SHORTCUTS.map((s) => s.id)).size).toBe(SHORTCUTS.length);
  });

  it("keeps global bindings unambiguous on both platforms", () => {
    for (const isMac of [true, false]) {
      const seen = new Map<string, string>();
      for (const s of SHORTCUTS.filter((s) => s.kind === ShortcutKind.Global)) {
        const keys = keysFor(s, isMac);
        if (!keys) continue;
        for (const code of Array.isArray(keys.code) ? keys.code : [keys.code]) {
          const signature = `${code}|${!!keys.mod}|${!!keys.shift}|${!!keys.alt}`;
          expect(seen.get(signature), `${s.id} collides with ${seen.get(signature)}`).toBeUndefined();
          seen.set(signature, s.id);
        }
      }
    }
  });

  it("resolves localized descriptions and scopes in both en and zh-CN", async () => {
    expect(shortcutDescription(ShortcutId.OpenSettings)).toBe("Open Settings");
    expect(shortcutScopeLabel(ShortcutScope.Global)).toBe("Global");

    await applyLocale("zh-CN");
    expect(shortcutDescription(ShortcutId.OpenSettings)).toBe("打开设置");
    expect(shortcutScopeLabel(ShortcutScope.Global)).toBe("全局");

    for (const s of SHORTCUTS) {
      const enText = shortcutDescription(s.id, "en");
      const zhText = shortcutDescription(s.id, "zh-CN");
      expect(enText.length).toBeGreaterThan(0);
      expect(zhText.length).toBeGreaterThan(0);
      expect(zhText).not.toBe(`shortcuts.items.${s.id}`);
    }
  });

  it("marks exactly the 16 single-chord global commands as customizable", () => {
    const customizable = SHORTCUTS.filter(isCustomizableShortcut).map((s) => s.id);
    expect(customizable).toEqual([
      ShortcutId.RepoTabPrev,
      ShortcutId.RepoTabNext,
      ShortcutId.ViewCommits,
      ShortcutId.ViewPulls,
      ShortcutId.OpenNavigator,
      ShortcutId.OpenSettings,
      ShortcutId.ToggleTerminal,
      ShortcutId.Review,
      ShortcutId.AiActions,
      ShortcutId.Push,
      ShortcutId.Pull,
      ShortcutId.NewBranch,
      ShortcutId.Stash,
      ShortcutId.MergeBack,
      ShortcutId.MergeForward,
      ShortcutId.BackToGraph,
    ]);
    expect(isCustomizableShortcut(byId(ShortcutId.RepoTabByIndex))).toBe(false);
    expect(isCustomizableShortcut(byId(ShortcutId.GraphSelect))).toBe(false);
    expect(isCustomizableShortcut(byId(ShortcutId.GraphSelectAdditive))).toBe(false);
    expect(isCustomizableShortcut(byId(ShortcutId.EditorSave))).toBe(false);
    expect(isCustomizableShortcut(byId(ShortcutId.SubmitForm))).toBe(false);
    expect(isCustomizableShortcut(byId(ShortcutId.Dismiss))).toBe(false);
  });
});

describe("overrides and formatting", () => {
  it("applies custom overrides and stops matching old defaults", () => {
    const overrides: ShortcutOverrides = {
      [ShortcutId.Push]: { mod: true, alt: true, code: "KeyP" },
    };
    const push = byId(ShortcutId.Push);
    expect(keysFor(push, true, overrides)).toEqual({ mod: true, alt: true, code: "KeyP" });
    expect(matchesEvent(push, chord({ code: "KeyP", metaKey: true, altKey: true }), true, overrides)).toBe(true);
    expect(matchesEvent(push, chord({ code: "KeyP", metaKey: true, shiftKey: true }), true, overrides)).toBe(false);
    expect(bindingParts(push, true, overrides)).toEqual(["⌘", "⌥", "P"]);
    expect(formatBinding(push, false, overrides)).toBe("Ctrl+Alt+P");
    expect(shortcutParts(ShortcutId.Push, true, overrides)).toEqual(["⌘", "⌥", "P"]);
    expect(formatShortcut(ShortcutId.Push, false, overrides)).toBe("Ctrl+Alt+P");
  });

  it("treats null overrides as unassigned across lookup, matching, and formatting", () => {
    const overrides: ShortcutOverrides = { [ShortcutId.AiActions]: null };
    const ai = byId(ShortcutId.AiActions);
    expect(keysFor(ai, true, overrides)).toBeNull();
    expect(matchesEvent(ai, chord({ code: "KeyA", metaKey: true, shiftKey: true }), true, overrides)).toBe(false);
    expect(bindingParts(ai, true, overrides)).toEqual([]);
    expect(formatBinding(ai, true, overrides)).toBe("");
    expect(shortcutParts(ShortcutId.AiActions, true, overrides)).toEqual([]);
    expect(formatShortcut(ShortcutId.AiActions, false, overrides)).toBe("");
  });

  it("supports bare single-key overrides without modifiers", () => {
    const overrides: ShortcutOverrides = { [ShortcutId.Pull]: { code: "KeyL" } };
    const pull = byId(ShortcutId.Pull);
    expect(matchesEvent(pull, chord({ code: "KeyL" }), true, overrides)).toBe(true);
    expect(matchesEvent(pull, chord({ code: "KeyL", shiftKey: true }), true, overrides)).toBe(false);
    expect(formatBinding(pull, true, overrides)).toBe("L");
    expect(formatBinding(pull, false, overrides)).toBe("L");
  });

  it("ignores overrides targeting non-customizable shortcuts", () => {
    const overrides: ShortcutOverrides = {
      [ShortcutId.EditorSave]: { mod: true, code: "KeyX" },
      [ShortcutId.RepoTabByIndex]: null,
    };
    expect(keysFor(byId(ShortcutId.EditorSave), true, overrides)).toEqual({ mod: true, code: "KeyS" });
    expect(keysFor(byId(ShortcutId.RepoTabByIndex), true, overrides)?.label).toBe("1…9");
  });

  it("formats expanded punctuation, navigation, function, space, tab, and numpad keys", () => {
    const samples: Array<[CustomShortcutKeys, string]> = [
      [{ code: "Space" }, "Space"],
      [{ code: "Tab" }, "Tab"],
      [{ code: "Period" }, "."],
      [{ code: "Slash" }, "/"],
      [{ code: "Backslash" }, "\\"],
      [{ code: "Semicolon" }, ";"],
      [{ code: "Quote" }, "'"],
      [{ code: "Backquote" }, "`"],
      [{ code: "Minus" }, "-"],
      [{ code: "Equal" }, "="],
      [{ code: "ArrowUp" }, "↑"],
      [{ code: "ArrowDown" }, "↓"],
      [{ code: "ArrowLeft" }, "←"],
      [{ code: "ArrowRight" }, "→"],
      [{ code: "Home" }, "Home"],
      [{ code: "End" }, "End"],
      [{ code: "Insert" }, "Ins"],
      [{ code: "Delete" }, "Del"],
      [{ code: "Backspace" }, "Backspace"],
      [{ code: "F1" }, "F1"],
      [{ code: "F12" }, "F12"],
      [{ code: "Numpad5" }, "Num5"],
      [{ code: "NumpadEnter" }, "Num↵"],
    ];
    for (const [keys, expected] of samples) {
      expect(formatKeys(keys, true)).toBe(expected);
    }
    expect(formatKeys(null, true)).toBe("");
  });
});

describe("chordFromKeyboardEvent", () => {
  it("normalizes platform mod, shift, alt, and bare keys", () => {
    expect(chordFromKeyboardEvent(chord({ code: "KeyP", metaKey: true, altKey: true }), true)).toEqual({
      code: "KeyP",
      mod: true,
      alt: true,
    });
    expect(chordFromKeyboardEvent(chord({ code: "KeyP", ctrlKey: true, shiftKey: true }), false)).toEqual({
      code: "KeyP",
      mod: true,
      shift: true,
    });
    expect(chordFromKeyboardEvent(chord({ code: "KeyL" }), true)).toEqual({ code: "KeyL" });
  });

  it("rejects modifier-only keys, empty or invalid codes, reserved Tab/Shift+Tab, and the non-primary modifier", () => {
    for (const code of [
      "",
      "NotAKeyboardCode",
      "Unidentified",
      "F0",
      "F25",
      "MetaLeft",
      "ControlRight",
      "ShiftLeft",
      "AltRight",
      "CapsLock",
      "OSLeft",
      "Fn",
    ]) {
      expect(isValidKeyCode(code)).toBe(false);
      expect(chordFromKeyboardEvent(chord({ code }), true)).toBeNull();
    }
    for (const code of [
      "KeyP",
      "Digit9",
      "F1",
      "F12",
      "F24",
      "Numpad5",
      "ArrowDown",
      "IntlBackslash",
      "IntlRo",
      "IntlYen",
      "Convert",
      "NonConvert",
      "KanaMode",
      "Lang1",
      "Lang2",
    ]) {
      expect(isValidKeyCode(code)).toBe(true);
      expect(chordFromKeyboardEvent(chord({ code }), true)).toEqual({ code });
    }
    expect(chordFromKeyboardEvent(chord({ code: "Tab" }), true)).toBeNull();
    expect(chordFromKeyboardEvent(chord({ code: "Tab", shiftKey: true }), true)).toBeNull();
    expect(chordFromKeyboardEvent(chord({ code: "Tab" }), false)).toBeNull();
    expect(chordFromKeyboardEvent(chord({ code: "Tab", shiftKey: true }), false)).toBeNull();
    expect(isReservedShortcutKeys({ code: "Tab" })).toBe(true);
    expect(isReservedShortcutKeys({ code: "Tab", shift: true })).toBe(true);
    expect(isReservedShortcutKeys({ code: "Tab", mod: true })).toBe(false);
    expect(chordFromKeyboardEvent(chord({ code: "KeyP", ctrlKey: true }), true)).toBeNull();
    expect(chordFromKeyboardEvent(chord({ code: "KeyP", metaKey: true }), false)).toBeNull();
  });
});

describe("isSameShortcutKeys", () => {
  it("compares modifiers, single codes, ranges, and nulls accurately", () => {
    expect(isSameShortcutKeys(null, null)).toBe(true);
    expect(isSameShortcutKeys(null, { code: "KeyA" })).toBe(false);
    expect(isSameShortcutKeys({ code: "KeyA" }, { code: "KeyA", mod: false })).toBe(true);
    expect(isSameShortcutKeys({ code: "KeyA", mod: true }, { code: "KeyA" })).toBe(false);
    expect(isSameShortcutKeys({ code: ["ArrowUp", "ArrowDown"] }, { code: ["ArrowUp", "ArrowDown"] })).toBe(true);
    expect(isSameShortcutKeys({ code: ["ArrowUp"] }, { code: "ArrowUp" })).toBe(false);
  });
});

describe("findShortcutConflict", () => {
  it("identifies replaceable conflicts against customizable shortcuts and respects overrides", () => {
    const pullDefault: CustomShortcutKeys = { mod: true, shift: true, code: "KeyL" };
    expect(findShortcutConflict(ShortcutId.Push, pullDefault, true, {})).toEqual({
      shortcut: byId(ShortcutId.Pull),
      replaceable: true,
    });

    // When Pull is unassigned, its former default is free.
    expect(findShortcutConflict(ShortcutId.Push, pullDefault, true, { [ShortcutId.Pull]: null })).toBeNull();

    // Colliding with another shortcut's custom override is detected.
    const custom: CustomShortcutKeys = { mod: true, alt: true, code: "KeyK" };
    expect(findShortcutConflict(ShortcutId.Push, custom, true, { [ShortcutId.Pull]: custom })).toEqual({
      shortcut: byId(ShortcutId.Pull),
      replaceable: true,
    });
  });

  it("identifies non-replaceable conflicts against fixed and range shortcuts", () => {
    expect(findShortcutConflict(ShortcutId.Push, { mod: true, code: "KeyS" }, true, {})).toEqual({
      shortcut: byId(ShortcutId.EditorSave),
      replaceable: false,
    });
    expect(findShortcutConflict(ShortcutId.Push, { mod: true, code: "Digit1" }, true, {})).toEqual({
      shortcut: byId(ShortcutId.RepoTabByIndex),
      replaceable: false,
    });
    expect(findShortcutConflict(ShortcutId.Push, { code: "ArrowUp" }, true, {})).toEqual({
      shortcut: byId(ShortcutId.GraphNav),
      replaceable: false,
    });
    expect(findShortcutConflict(ShortcutId.Push, { shift: true, code: "ArrowDown" }, true, {})).toEqual({
      shortcut: byId(ShortcutId.GraphNav),
      replaceable: false,
    });
    expect(findShortcutConflict(ShortcutId.Push, { code: "Enter" }, true, {})).toEqual({
      shortcut: byId(ShortcutId.GraphSelect),
      replaceable: false,
    });
    expect(findShortcutConflict(ShortcutId.Push, { code: "NumpadEnter" }, true, {})).toEqual({
      shortcut: byId(ShortcutId.GraphSelect),
      replaceable: false,
    });
    expect(findShortcutConflict(ShortcutId.Push, { shift: true, code: "NumpadEnter" }, false, {})).toEqual({
      shortcut: byId(ShortcutId.GraphSelect),
      replaceable: false,
    });
    expect(findShortcutConflict(ShortcutId.Push, { shift: true, code: "Enter" }, true, {})).toEqual({
      shortcut: byId(ShortcutId.GraphSelect),
      replaceable: false,
    });
    expect(findShortcutConflict(ShortcutId.Push, { code: "Space" }, false, {})).toEqual({
      shortcut: byId(ShortcutId.GraphSelect),
      replaceable: false,
    });
    expect(findShortcutConflict(ShortcutId.Push, { shift: true, code: "Space" }, false, {})).toEqual({
      shortcut: byId(ShortcutId.GraphSelect),
      replaceable: false,
    });
    expect(findShortcutConflict(ShortcutId.Push, { mod: true, code: "Space" }, true, {})).toEqual({
      shortcut: byId(ShortcutId.GraphSelectAdditive),
      replaceable: false,
    });
    expect(findShortcutConflict(ShortcutId.Push, { mod: true, shift: true, code: "Space" }, false, {})).toEqual({
      shortcut: byId(ShortcutId.GraphSelectAdditive),
      replaceable: false,
    });
    // Fixed SubmitForm takes precedence over customizable Review for Push.
    expect(findShortcutConflict(ShortcutId.Push, { mod: true, code: "Enter" }, true, {})).toEqual({
      shortcut: byId(ShortcutId.SubmitForm),
      replaceable: false,
    });
  });

  it("allows Review to restore its own default ⌘Enter without being blocked by SubmitForm", () => {
    const overrides: ShortcutOverrides = { [ShortcutId.Review]: { mod: true, alt: true, code: "KeyR" } };
    expect(findShortcutConflict(ShortcutId.Review, { mod: true, code: "Enter" }, true, overrides)).toBeNull();
  });
});

describe("sanitizeShortcutOverrides", () => {
  it("returns empty object for non-object inputs", () => {
    for (const bad of [null, undefined, "str", 42, true, []]) {
      expect(sanitizeShortcutOverrides(bad, true)).toEqual({});
    }
  });

  it("drops unknown IDs, non-customizable IDs, malformed chords, and redundant defaults", () => {
    const result = sanitizeShortcutOverrides(
      {
        unknownAction: { mod: true, code: "KeyZ" },
        [ShortcutId.EditorSave]: { mod: true, code: "KeyX" },
        [ShortcutId.RepoTabByIndex]: null,
        [ShortcutId.Push]: { code: "" },
        [ShortcutId.BackToGraph]: { mod: true, code: "NotAKeyboardCode" },
        [ShortcutId.Review]: { code: "Unidentified" },
        [ShortcutId.Pull]: { code: "ShiftLeft" },
        [ShortcutId.Stash]: { code: "KeyX", mod: "yes" },
        [ShortcutId.NewBranch]: { mod: true, code: "KeyB" }, // matches default
        [ShortcutId.ToggleTerminal]: { mod: true, alt: true, code: "KeyT", shift: false },
        [ShortcutId.OpenNavigator]: { code: "Convert" },
        [ShortcutId.ViewCommits]: { code: "KanaMode" },
        [ShortcutId.ViewPulls]: { code: "NonConvert" },
        [ShortcutId.AiActions]: null,
      },
      true,
    );
    expect(result).toEqual({
      [ShortcutId.ToggleTerminal]: { mod: true, alt: true, code: "KeyT" },
      [ShortcutId.OpenNavigator]: { code: "Convert" },
      [ShortcutId.ViewCommits]: { code: "KanaMode" },
      [ShortcutId.ViewPulls]: { code: "NonConvert" },
      [ShortcutId.AiActions]: null,
    });
  });

  it("drops custom bindings that collide with fixed shortcuts or untouched defaults", () => {
    const result = sanitizeShortcutOverrides(
      {
        [ShortcutId.Push]: { mod: true, code: "KeyS" }, // collides with EditorSave
        [ShortcutId.Pull]: { mod: true, code: "Digit3" }, // collides with RepoTabByIndex
        [ShortcutId.NewBranch]: { mod: true, shift: true, code: "Space" }, // collides with GraphSelectAdditive (Shift)
        [ShortcutId.Review]: { shift: true, code: "Space" }, // collides with GraphSelect (Shift)
        [ShortcutId.AiActions]: { shift: true, code: "Enter" }, // collides with GraphSelect (Shift)
        [ShortcutId.ViewCommits]: { code: "NumpadEnter" }, // collides with GraphSelect (NumpadEnter)
        [ShortcutId.BackToGraph]: { shift: true, code: "ArrowUp" }, // collides with GraphNav (Shift)
        [ShortcutId.OpenSettings]: { code: "Tab" }, // reserved focus traversal
        [ShortcutId.OpenNavigator]: { code: "Tab", shift: true }, // reserved focus traversal
        [ShortcutId.Stash]: { mod: true, shift: true, code: "KeyP" }, // collides with untouched Push default
      },
      true,
    );
    expect(result).toEqual({});
  });

  it("preserves valid replacement and swap pairs and resolves duplicate custom chords first-wins", () => {
    // Replacement: Push takes Pull's default, Pull is unassigned.
    expect(
      sanitizeShortcutOverrides(
        {
          [ShortcutId.Push]: { mod: true, shift: true, code: "KeyL" },
          [ShortcutId.Pull]: null,
        },
        true,
      ),
    ).toEqual({
      [ShortcutId.Push]: { mod: true, shift: true, code: "KeyL" },
      [ShortcutId.Pull]: null,
    });

    // Clean swap between Push and Pull.
    expect(
      sanitizeShortcutOverrides(
        {
          [ShortcutId.Push]: { mod: true, shift: true, code: "KeyL" },
          [ShortcutId.Pull]: { mod: true, shift: true, code: "KeyP" },
        },
        true,
      ),
    ).toEqual({
      [ShortcutId.Push]: { mod: true, shift: true, code: "KeyL" },
      [ShortcutId.Pull]: { mod: true, shift: true, code: "KeyP" },
    });

    // Duplicate custom chord: first entry wins, second falls back to default.
    expect(
      sanitizeShortcutOverrides(
        {
          [ShortcutId.Push]: { mod: true, alt: true, code: "KeyK" },
          [ShortcutId.Pull]: { mod: true, alt: true, code: "KeyK" },
        },
        true,
      ),
    ).toEqual({
      [ShortcutId.Push]: { mod: true, alt: true, code: "KeyK" },
    });

    // Cascade: Pull's bad override falls back to Pull's default, which then invalidates Push claiming Pull's default.
    expect(
      sanitizeShortcutOverrides(
        {
          [ShortcutId.Push]: { mod: true, shift: true, code: "KeyL" },
          [ShortcutId.Pull]: { mod: true, code: "KeyS" },
        },
        true,
      ),
    ).toEqual({});
  });

  it("validates against platform-specific defaults", () => {
    // Ctrl+PageDown is RepoTabNext's default on non-macOS (redundant there),
    // but a valid custom override on macOS.
    expect(
      sanitizeShortcutOverrides({ [ShortcutId.RepoTabNext]: { mod: true, code: "PageDown" } }, false),
    ).toEqual({});
    expect(
      sanitizeShortcutOverrides({ [ShortcutId.RepoTabNext]: { mod: true, code: "PageDown" } }, true),
    ).toEqual({ [ShortcutId.RepoTabNext]: { mod: true, code: "PageDown" } });
  });
});

describe("terminal-safe bindings", () => {
  it("preserves shell control chords on Windows/Linux while allowing built-in defaults and Ctrl+Shift custom chords", () => {
    const toggle = byId(ShortcutId.ToggleTerminal);
    const push = byId(ShortcutId.Push);

    // Non-terminal-safe shortcut never fires with terminal focus.
    expect(isTerminalSafeBinding(push, { mod: true, shift: true, code: "KeyP" }, false)).toBe(false);

    // Built-in Windows/Linux tab defaults and Ctrl+Shift+T ToggleTerminal default are terminal-safe,
    // while plain Ctrl+T stays available to Bash (transpose-chars).
    expect(isTerminalSafeBinding(toggle, { mod: true, shift: true, code: "KeyT" }, false)).toBe(true);
    expect(isTerminalSafeBinding(toggle, { mod: true, code: "KeyT" }, false)).toBe(false);
    expect(isTerminalSafeBinding(byId(ShortcutId.RepoTabNext), { mod: true, code: "PageDown" }, false)).toBe(true);

    // Custom plain Ctrl+C, Alt+T, Ctrl+Alt+T, Ctrl+Shift+- (_), Ctrl+Shift+2 (@), or bare key stand down.
    expect(isTerminalSafeBinding(toggle, { mod: true, code: "KeyC" }, false)).toBe(false);
    expect(isTerminalSafeBinding(toggle, { alt: true, code: "KeyT" }, false)).toBe(false);
    expect(isTerminalSafeBinding(toggle, { mod: true, alt: true, code: "KeyT" }, false)).toBe(false);
    expect(isTerminalSafeBinding(toggle, { mod: true, shift: true, code: "Minus" }, false)).toBe(false);
    expect(isTerminalSafeBinding(toggle, { mod: true, shift: true, code: "Digit2" }, false)).toBe(false);
    expect(isTerminalSafeBinding(toggle, { code: "KeyT" }, false)).toBe(false);

    // Non-US layouts: Ctrl+Shift+Slash producing `_` (C0 US) or `@` (C0 NUL) must stay with xterm.
    const ctrlShiftSlash: ShortcutOverrides = {
      [ShortcutId.ToggleTerminal]: { mod: true, shift: true, code: "Slash" },
    };
    expect(
      matchTerminalSafeShortcut(
        chord({ code: "Slash", key: "_", ctrlKey: true, shiftKey: true }),
        false,
        ctrlShiftSlash,
      ),
    ).toBeNull();
    expect(
      matchTerminalSafeShortcut(
        chord({ code: "Slash", key: "@", ctrlKey: true, shiftKey: true }),
        false,
        ctrlShiftSlash,
      ),
    ).toBeNull();
    expect(
      matchTerminalSafeShortcut(
        chord({ code: "Slash", key: "?", ctrlKey: true, shiftKey: true }),
        false,
        ctrlShiftSlash,
      ),
    ).toBe(ShortcutId.ToggleTerminal);

    // On macOS, Command (mod) chords are terminal-safe while bare/Alt-only chords stand down.
    expect(isTerminalSafeBinding(toggle, { mod: true, code: "KeyC" }, true)).toBe(true);
    expect(isTerminalSafeBinding(toggle, { alt: true, code: "KeyT" }, true)).toBe(false);
    expect(isTerminalSafeBinding(toggle, { code: "KeyT" }, true)).toBe(false);

    const ctrlCOverride: ShortcutOverrides = { [ShortcutId.ToggleTerminal]: { mod: true, code: "KeyC" } };
    expect(matchesTerminalSafeShortcut(chord({ code: "KeyC", ctrlKey: true }), false, ctrlCOverride)).toBe(false);

    const ctrlShiftTOverride: ShortcutOverrides = {
      [ShortcutId.ToggleTerminal]: { mod: true, shift: true, code: "KeyT" },
    };
    expect(
      matchesTerminalSafeShortcut(chord({ code: "KeyT", ctrlKey: true, shiftKey: true }), false, ctrlShiftTOverride),
    ).toBe(true);
  });
});

describe("matchesContextualEvent", () => {
  it("aligns contextual file-list and graph handlers with fixed registry rules", () => {
    const fileNav = byId(ShortcutId.FileListNav);
    expect(matchesContextualEvent(fileNav, chord({ code: "", key: "ArrowDown" }), false)).toBe(true);
    expect(matchesContextualEvent(fileNav, chord({ code: "ArrowDown", ctrlKey: true }), false)).toBe(false);
    expect(matchesContextualEvent(fileNav, chord({ code: "ArrowDown", shiftKey: true }), false)).toBe(false);

    const graphSelect = byId(ShortcutId.GraphSelect);
    expect(matchesContextualEvent(graphSelect, chord({ code: "", key: "Enter" }), false)).toBe(true);
    expect(matchesContextualEvent(graphSelect, chord({ code: "", key: " ", shiftKey: true }), false)).toBe(true);
    expect(matchesContextualEvent(graphSelect, chord({ code: "Enter", altKey: true }), false)).toBe(false);
    expect(matchesContextualEvent(graphSelect, chord({ code: "Space", altKey: true }), false)).toBe(false);

    // Num Lock off: Numpad8/Numpad2 reporting ArrowUp/ArrowDown navigate contextual views
    // and normalize to ArrowUp/ArrowDown in recording/matching; Num Lock on preserves Numpad8/Numpad2.
    expect(keyCodeOf({ code: "Numpad8", key: "ArrowUp" })).toBe("ArrowUp");
    expect(keyCodeOf({ code: "Numpad2", key: "ArrowDown" })).toBe("ArrowDown");
    expect(keyCodeOf({ code: "Numpad8", key: "8" })).toBe("Numpad8");
    expect(matchesContextualEvent(fileNav, chord({ code: "Numpad8", key: "ArrowUp" }), false)).toBe(true);
    expect(matchesContextualEvent(fileNav, chord({ code: "Numpad2", key: "ArrowDown" }), false)).toBe(true);
    expect(matchesContextualEvent(fileNav, chord({ code: "Numpad8", key: "8" }), false)).toBe(false);
    expect(matchesContextualEvent(byId(ShortcutId.GraphNav), chord({ code: "Numpad8", key: "ArrowUp" }), false)).toBe(
      true,
    );
    expect(matchesContextualEvent(byId(ShortcutId.GraphNav), chord({ code: "Numpad8", key: "8" }), false)).toBe(false);
    expect(chordFromKeyboardEvent(chord({ code: "Numpad8", key: "ArrowUp" }), false)).toEqual({ code: "ArrowUp" });
    expect(chordFromKeyboardEvent(chord({ code: "Numpad8", key: "8" }), false)).toEqual({ code: "Numpad8" });
    const numpadPush: ShortcutOverrides = { [ShortcutId.Push]: { code: "Numpad8" } };
    expect(matchesEvent(byId(ShortcutId.Push), chord({ code: "Numpad8", key: "8" }), false, numpadPush)).toBe(true);
    expect(matchesEvent(byId(ShortcutId.Push), chord({ code: "Numpad8", key: "ArrowUp" }), false, numpadPush)).toBe(
      false,
    );
  });
});

describe("keyboard layouts", () => {
  const mod = { metaKey: true, ctrlKey: false, shiftKey: false, altKey: false };
  const matched = (event: Partial<KeyChord> & { code: string }) =>
    SHORTCUTS.filter(
      (s) => s.kind === ShortcutKind.Global && matchesEvent(s, { ...mod, ...event }, true),
    ).map((s) => s.id);

  it.each([
    ["AZERTY Z", { code: "KeyW", key: "z" }, [ShortcutId.MergeBack]],
    ["AZERTY W", { code: "KeyZ", key: "w" }, []],
    ["AZERTY ⇧A", { code: "KeyQ", key: "A", shiftKey: true }, [ShortcutId.AiActions]],
    ["AZERTY ⇧Q", { code: "KeyA", key: "Q", shiftKey: true }, []],
    ["AZERTY comma", { code: "KeyM", key: "," }, [ShortcutId.OpenSettings]],
    ["AZERTY digit row", { code: "Digit6", key: "-" }, [ShortcutId.RepoTabByIndex]],
    ["QWERTZ Z", { code: "KeyY", key: "z" }, [ShortcutId.MergeBack]],
    ["QWERTZ Y", { code: "KeyZ", key: "y" }, []],
    ["QWERTZ ⇧Ü", { code: "BracketLeft", key: "Ü", shiftKey: true }, [ShortcutId.RepoTabPrev]],
    ["Dvorak ⌥F", { code: "KeyY", key: "ƒ", keyCode: 70, altKey: true }, [ShortcutId.OpenNavigator]],
    ["Russian Я", { code: "KeyZ", key: "я" }, [ShortcutId.MergeBack]],
  ])("resolves %s by its printed character", (_name, event, expected) => {
    expect(matched(event)).toEqual(expected);
  });

  it("records the printed character, so Settings shows the key that was pressed", () => {
    expect(chordFromKeyboardEvent({ ...mod, code: "KeyW", key: "z" }, true)).toEqual({
      mod: true,
      code: "KeyZ",
    });
  });

  it("does not take a symbol for the letter at its US position", () => {
    expect(chordFromKeyboardEvent({ ...mod, code: "KeyM", key: "?" }, true)).toBeNull();
  });

  it("leaves keypad symbols alone", () => {
    expect(keyCodeOf({ code: "NumpadDecimal", key: "." })).toBe("NumpadDecimal");
  });
});
