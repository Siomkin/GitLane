import { describe, expect, it } from "vitest";
import { ShortcutId, type ShortcutOverrides } from "@/lib/shortcuts";
import { createShortcutsSlice, persistedShortcuts, type ShortcutsSlice } from "./shortcuts";

function makeSlice() {
  let state: ShortcutsSlice;
  const set = (
    partial: Partial<ShortcutsSlice> | ((s: ShortcutsSlice) => Partial<ShortcutsSlice>),
  ) => {
    const patch = typeof partial === "function" ? partial(state) : partial;
    state = { ...state, ...patch };
  };
  state = createShortcutsSlice(set);
  return {
    get: () => state,
  };
}

describe("ShortcutsSlice", () => {
  it("sets a custom override and clears it when recording the platform default", () => {
    const store = makeSlice();
    expect(store.get().shortcutOverrides).toEqual({});

    store.get().setShortcutOverride(ShortcutId.Push, { mod: true, alt: true, code: "KeyP" }, true);
    expect(store.get().shortcutOverrides).toEqual({
      [ShortcutId.Push]: { mod: true, alt: true, code: "KeyP" },
    });

    // Recording Push's own default removes the override rather than storing a duplicate.
    store.get().setShortcutOverride(ShortcutId.Push, { mod: true, shift: true, code: "KeyP" }, true);
    expect(store.get().shortcutOverrides).toEqual({});
  });

  it("unbinds the displaced shortcut when replacing a conflict", () => {
    const store = makeSlice();
    store
      .get()
      .setShortcutOverride(ShortcutId.Push, { mod: true, shift: true, code: "KeyL" }, true, ShortcutId.Pull);

    expect(store.get().shortcutOverrides).toEqual({
      [ShortcutId.Push]: { mod: true, shift: true, code: "KeyL" },
      [ShortcutId.Pull]: null,
    });
  });

  it("ignores non-customizable targets and non-customizable replaceConflictId", () => {
    const store = makeSlice();
    store.get().setShortcutOverride(ShortcutId.EditorSave, { mod: true, code: "KeyX" }, true);
    expect(store.get().shortcutOverrides).toEqual({});

    store
      .get()
      .setShortcutOverride(ShortcutId.Push, { mod: true, alt: true, code: "KeyP" }, true, ShortcutId.EditorSave);
    expect(store.get().shortcutOverrides).toEqual({
      [ShortcutId.Push]: { mod: true, alt: true, code: "KeyP" },
    });

    // Reserved focus traversal chords (Tab / Shift+Tab) and invalid codes are ignored.
    store.get().setShortcutOverride(ShortcutId.OpenSettings, { code: "Tab" }, true);
    store.get().setShortcutOverride(ShortcutId.OpenNavigator, { code: "Tab", shift: true }, false);
    store.get().setShortcutOverride(ShortcutId.Pull, { mod: true, code: "NotAKeyboardCode" }, false);
    expect(store.get().shortcutOverrides).toEqual({
      [ShortcutId.Push]: { mod: true, alt: true, code: "KeyP" },
    });
  });

  it("resets a single shortcut without touching unrelated overrides", () => {
    const store = makeSlice();
    store.get().setShortcutOverride(ShortcutId.Push, { mod: true, alt: true, code: "KeyP" }, true);
    store
      .get()
      .setShortcutOverride(ShortcutId.NewBranch, { mod: true, shift: true, code: "KeyL" }, true, ShortcutId.Pull);

    store.get().resetShortcutOverride(ShortcutId.Push, true);
    expect(store.get().shortcutOverrides).toEqual({
      [ShortcutId.NewBranch]: { mod: true, shift: true, code: "KeyL" },
      [ShortcutId.Pull]: null,
    });
  });

  it("unbinds another custom override that currently claims the restored default chord", () => {
    const store = makeSlice();
    // Pull takes Push's default (⌘⇧P), leaving Push unassigned.
    store
      .get()
      .setShortcutOverride(ShortcutId.Pull, { mod: true, shift: true, code: "KeyP" }, true, ShortcutId.Push);
    expect(store.get().shortcutOverrides).toEqual({
      [ShortcutId.Pull]: { mod: true, shift: true, code: "KeyP" },
      [ShortcutId.Push]: null,
    });

    // Resetting Push restores Push's default (⌘⇧P) and unbinds Pull so no duplicate exists.
    store.get().resetShortcutOverride(ShortcutId.Push, true);
    expect(store.get().shortcutOverrides).toEqual({
      [ShortcutId.Pull]: null,
    });
  });

  it("resets all overrides at once and exports persistedShortcuts", () => {
    const store = makeSlice();
    store.get().setShortcutOverride(ShortcutId.Push, { code: "KeyP" }, false);
    store.get().setShortcutOverride(ShortcutId.Pull, { code: "KeyL" }, false);

    const persisted = persistedShortcuts(store.get());
    expect(persisted).toEqual<{ shortcutOverrides: ShortcutOverrides }>({
      shortcutOverrides: {
        [ShortcutId.Push]: { code: "KeyP" },
        [ShortcutId.Pull]: { code: "KeyL" },
      },
    });

    store.get().resetAllShortcutOverrides();
    expect(store.get().shortcutOverrides).toEqual({});
  });
});
