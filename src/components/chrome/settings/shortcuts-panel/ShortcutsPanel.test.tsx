import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { isMac } from "@/lib/platform";
import { SHORTCUTS, ShortcutId, bindingParts, keysFor, shortcutDescription } from "@/lib/shortcuts";
import { useUi } from "@/store/ui";
import { DIALOG_LAYER, ModalFrame } from "@/components/chrome/overlays/dialogs/frame";
import { ShortcutsPanel } from "./ShortcutsPanel";

const mod = isMac ? { metaKey: true } : { ctrlKey: true };

beforeEach(() => {
  useUi.getState().resetAllShortcutOverrides();
});

function editButtonFor(id: ShortcutId) {
  return screen.getByRole("button", {
    name: `Change shortcut for ${shortcutDescription(id)}`,
  });
}

function resetButtonFor(id: ShortcutId) {
  return screen.getByRole("button", {
    name: `Reset ${shortcutDescription(id)} to default`,
  });
}

describe("ShortcutsPanel", () => {
  it("lists every shortcut available on this platform", () => {
    render(<ShortcutsPanel />);

    for (const shortcut of SHORTCUTS) {
      if (!keysFor(shortcut, isMac)) continue;
      expect(screen.getByText(shortcutDescription(shortcut.id))).toBeInTheDocument();
    }
  });

  it("writes the keys the way this platform writes them", () => {
    render(<ShortcutsPanel />);

    const navigator = SHORTCUTS.find((s) => s.id === ShortcutId.OpenNavigator)!;
    const row = screen.getByText(shortcutDescription(navigator.id)).closest("div")!;
    for (const part of bindingParts(navigator, isMac)) {
      expect(within(row).getByText(part)).toBeInTheDocument();
    }
  });

  it("groups shortcuts under their scope", () => {
    render(<ShortcutsPanel />);

    expect(screen.getByText("GLOBAL")).toBeInTheDocument();
    expect(screen.getByText("DIALOGS")).toBeInTheDocument();
  });

  it("keeps fixed contextual and range shortcuts read-only with no edit or reset controls", () => {
    render(<ShortcutsPanel />);

    for (const fixedId of [
      ShortcutId.RepoTabByIndex,
      ShortcutId.GraphSelect,
      ShortcutId.GraphSelectAdditive,
      ShortcutId.EditorSave,
      ShortcutId.SubmitForm,
      ShortcutId.Dismiss,
    ]) {
      expect(
        screen.queryByRole("button", {
          name: `Change shortcut for ${shortcutDescription(fixedId)}`,
        }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", {
          name: `Reset ${shortcutDescription(fixedId)} to default`,
        }),
      ).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: "Reset all" })).not.toBeInTheDocument();
  });

  it("records a modified chord, ignores modifier-only presses, and clears override when recording the default", () => {
    render(<ShortcutsPanel />);

    fireEvent.click(editButtonFor(ShortcutId.Push));
    expect(screen.getByText("Press shortcut…")).toBeInTheDocument();

    // Pressing Shift or Control alone stays in recording mode.
    fireEvent.keyDown(window, { code: "ShiftLeft", key: "Shift", shiftKey: true });
    fireEvent.keyDown(window, { code: "ControlLeft", key: "Control", ctrlKey: true });
    // Reserved focus traversal chords (Tab and Shift+Tab) are never accepted as bindings.
    fireEvent.keyDown(window, { code: "Tab", key: "Tab" });
    fireEvent.keyDown(window, { code: "Tab", key: "Tab", shiftKey: true });
    expect(screen.getByText("Press shortcut…")).toBeInTheDocument();
    expect(useUi.getState().shortcutOverrides).toEqual({});

    // Capturing mod+Alt+P saves the custom binding and marks Modified.
    fireEvent.keyDown(window, { ...mod, altKey: true, code: "KeyP", key: "p" });
    expect(screen.queryByText("Press shortcut…")).not.toBeInTheDocument();
    expect(useUi.getState().shortcutOverrides[ShortcutId.Push]).toEqual({
      mod: true,
      alt: true,
      code: "KeyP",
    });
    expect(screen.getByText("Modified")).toBeInTheDocument();
    expect(resetButtonFor(ShortcutId.Push)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset all" })).toBeInTheDocument();

    // Recording Push's own default clears the override and removes Modified.
    fireEvent.click(editButtonFor(ShortcutId.Push));
    fireEvent.keyDown(window, { ...mod, shiftKey: true, code: "KeyP", key: "P" });
    expect(useUi.getState().shortcutOverrides).toEqual({});
    expect(screen.queryByText("Modified")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset all" })).not.toBeInTheDocument();
  });

  it("records bare single-key shortcuts and resets to default on unmodified Backspace or Delete", () => {
    render(<ShortcutsPanel />);

    fireEvent.click(editButtonFor(ShortcutId.Pull));
    fireEvent.keyDown(window, { code: "KeyL", key: "l" });
    expect(useUi.getState().shortcutOverrides[ShortcutId.Pull]).toEqual({ code: "KeyL" });

    // Unmodified Backspace restores default.
    fireEvent.click(editButtonFor(ShortcutId.Pull));
    fireEvent.keyDown(window, { code: "Backspace", key: "Backspace" });
    expect(useUi.getState().shortcutOverrides).toEqual({});

    // Rebind again, then unmodified Delete restores default.
    fireEvent.click(editButtonFor(ShortcutId.Pull));
    fireEvent.keyDown(window, { code: "KeyJ", key: "j" });
    expect(useUi.getState().shortcutOverrides[ShortcutId.Pull]).toEqual({ code: "KeyJ" });

    fireEvent.click(editButtonFor(ShortcutId.Pull));
    fireEvent.keyDown(window, { code: "Delete", key: "Delete" });
    expect(useUi.getState().shortcutOverrides).toEqual({});
  });

  it("handles replaceable conflicts with Replace and Choose another, unbinding the displaced shortcut", () => {
    render(<ShortcutsPanel />);

    // Record Push and press Pull's default (mod+Shift+L).
    fireEvent.click(editButtonFor(ShortcutId.Push));
    fireEvent.keyDown(window, { ...mod, shiftKey: true, code: "KeyL", key: "L" });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(shortcutDescription(ShortcutId.Pull));
    expect(within(alert).getByRole("button", { name: "Replace" })).toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Choose another" })).toBeInTheDocument();

    // Choosing another returns to recording without changing either binding.
    fireEvent.click(within(alert).getByRole("button", { name: "Choose another" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Press shortcut…")).toBeInTheDocument();
    expect(useUi.getState().shortcutOverrides).toEqual({});

    // Press Pull's default again and confirm Replace.
    fireEvent.keyDown(window, { ...mod, shiftKey: true, code: "KeyL", key: "L" });
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(useUi.getState().shortcutOverrides).toEqual({
      [ShortcutId.Push]: { mod: true, shift: true, code: "KeyL" },
      [ShortcutId.Pull]: null,
    });
    expect(within(editButtonFor(ShortcutId.Pull)).getByText("Not set")).toBeInTheDocument();
  });

  it("warns on fixed shortcut conflicts without offering a Replace button", () => {
    render(<ShortcutsPanel />);

    // Collide with contextual EditorSave (mod+S).
    fireEvent.click(editButtonFor(ShortcutId.Push));
    fireEvent.keyDown(window, { ...mod, code: "KeyS", key: "s" });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(shortcutDescription(ShortcutId.EditorSave));
    expect(within(alert).queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Choose another" })).toBeInTheDocument();
    expect(useUi.getState().shortcutOverrides).toEqual({});

    // Choose another resumes recording; collide with multi-key range RepoTabByIndex (mod+1).
    fireEvent.click(within(alert).getByRole("button", { name: "Choose another" }));
    fireEvent.keyDown(window, { ...mod, code: "Digit1", key: "1" });
    const rangeAlert = screen.getByRole("alert");
    expect(rangeAlert).toHaveTextContent(shortcutDescription(ShortcutId.RepoTabByIndex));
    expect(within(rangeAlert).queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();
    expect(useUi.getState().shortcutOverrides).toEqual({});

    // Collide with fixed graph additive-selection chord (mod+Space).
    fireEvent.click(within(rangeAlert).getByRole("button", { name: "Choose another" }));
    fireEvent.keyDown(window, { ...mod, code: "Space", key: " " });
    const graphAlert = screen.getByRole("alert");
    expect(graphAlert).toHaveTextContent(shortcutDescription(ShortcutId.GraphSelectAdditive));
    expect(within(graphAlert).queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();
    expect(useUi.getState().shortcutOverrides).toEqual({});

    // Collide with fixed graph bare Enter and Shift-modified selection bindings.
    fireEvent.click(within(graphAlert).getByRole("button", { name: "Choose another" }));
    fireEvent.keyDown(window, { code: "Enter", key: "Enter" });
    const enterAlert = screen.getByRole("alert");
    expect(enterAlert).toHaveTextContent(shortcutDescription(ShortcutId.GraphSelect));
    expect(within(enterAlert).queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();

    fireEvent.click(within(enterAlert).getByRole("button", { name: "Choose another" }));
    fireEvent.keyDown(window, { code: "Space", key: " ", shiftKey: true });
    const shiftSpaceAlert = screen.getByRole("alert");
    expect(shiftSpaceAlert).toHaveTextContent(shortcutDescription(ShortcutId.GraphSelect));
    expect(within(shiftSpaceAlert).queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();

    fireEvent.click(within(shiftSpaceAlert).getByRole("button", { name: "Choose another" }));
    fireEvent.keyDown(window, { ...mod, code: "Space", key: " ", shiftKey: true });
    const modShiftSpaceAlert = screen.getByRole("alert");
    expect(modShiftSpaceAlert).toHaveTextContent(shortcutDescription(ShortcutId.GraphSelectAdditive));
    expect(within(modShiftSpaceAlert).queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();

    // Num Lock off keypad Up reports ArrowUp and conflicts with fixed GraphNav;
    // Num Lock on reports "8" and saves cleanly as Numpad8.
    fireEvent.click(within(modShiftSpaceAlert).getByRole("button", { name: "Choose another" }));
    fireEvent.keyDown(window, { code: "Numpad8", key: "ArrowUp" });
    const keypadNavAlert = screen.getByRole("alert");
    expect(keypadNavAlert).toHaveTextContent(shortcutDescription(ShortcutId.GraphNav));
    expect(within(keypadNavAlert).queryByRole("button", { name: "Replace" })).not.toBeInTheDocument();
    expect(useUi.getState().shortcutOverrides).toEqual({});

    fireEvent.click(within(keypadNavAlert).getByRole("button", { name: "Choose another" }));
    fireEvent.keyDown(window, { code: "Numpad8", key: "8" });
    expect(useUi.getState().shortcutOverrides[ShortcutId.Push]).toEqual({ code: "Numpad8" });
  });

  it("supports conflict-safe per-row reset and global Reset all", () => {
    // Pull took Push's default (mod+Shift+P), leaving Push unassigned; Stash also custom.
    useUi.setState({
      shortcutOverrides: {
        [ShortcutId.Pull]: { mod: true, shift: true, code: "KeyP" },
        [ShortcutId.Push]: null,
        [ShortcutId.Stash]: { mod: true, alt: true, code: "KeyS" },
      },
    });
    render(<ShortcutsPanel />);

    // Resetting Push restores Push's default and unbinds Pull while leaving Stash intact.
    fireEvent.click(resetButtonFor(ShortcutId.Push));
    expect(useUi.getState().shortcutOverrides).toEqual({
      [ShortcutId.Pull]: null,
      [ShortcutId.Stash]: { mod: true, alt: true, code: "KeyS" },
    });

    // Reset all restores everything and hides the Reset all button.
    fireEvent.click(screen.getByRole("button", { name: "Reset all" }));
    expect(useUi.getState().shortcutOverrides).toEqual({});
    expect(screen.queryByRole("button", { name: "Reset all" })).not.toBeInTheDocument();
  });

  it("claims Escape ownership while recording or resolving a conflict without closing Settings", () => {
    const onDismiss = vi.fn();
    render(
      <ModalFrame z={DIALOG_LAYER.Top} label="Settings" onDismiss={onDismiss}>
        <ShortcutsPanel />
      </ModalFrame>,
    );

    // 1. Escape cancels recording without closing Settings.
    fireEvent.click(editButtonFor(ShortcutId.Push));
    expect(screen.getByText("Press shortcut…")).toBeInTheDocument();

    fireEvent.keyDown(window, { code: "Escape", key: "Escape" });
    expect(screen.queryByText("Press shortcut…")).not.toBeInTheDocument();
    expect(onDismiss).not.toHaveBeenCalled();

    // 2. Escape cancels a pending conflict without closing Settings.
    fireEvent.click(editButtonFor(ShortcutId.Push));
    fireEvent.keyDown(window, { ...mod, shiftKey: true, code: "KeyL", key: "L" });
    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.keyDown(window, { code: "Escape", key: "Escape" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(onDismiss).not.toHaveBeenCalled();
    expect(useUi.getState().shortcutOverrides).toEqual({});

    // 3. A subsequent Escape (now that recording/conflict is inactive) closes Settings.
    fireEvent.keyDown(window, { code: "Escape", key: "Escape" });
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});
