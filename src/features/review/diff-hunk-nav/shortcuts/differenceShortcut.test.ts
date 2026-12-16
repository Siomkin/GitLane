// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { useUi } from "@/store/ui";
import {
  canHandleDifferenceShortcut,
  differenceNavStepKeys,
  matchDifferenceNavDirection,
  ownsArrowKeys,
} from "./differenceShortcut";

afterEach(() => {
  document.body.innerHTML = "";
  useUi.setState({ settingsOpen: false });
});

describe("ownsArrowKeys", () => {
  it("recognizes text fields, contenteditable and the terminal host", () => {
    for (const tag of ["input", "textarea", "select"]) {
      const el = document.createElement(tag);
      document.body.appendChild(el);
      expect(ownsArrowKeys(el)).toBe(true);
    }
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.appendChild(editable);
    expect(ownsArrowKeys(editable)).toBe(true);
    const terminal = document.createElement("div");
    terminal.setAttribute("data-terminal-host", "");
    document.body.appendChild(terminal);
    expect(ownsArrowKeys(terminal)).toBe(true);
    expect(ownsArrowKeys(document.createElement("div"))).toBe(false);
    expect(ownsArrowKeys(null)).toBe(false);
  });
});

describe("canHandleDifferenceShortcut & matchDifferenceNavDirection", () => {
  it("blocks when overlays or aria-modal dialogs are open", () => {
    const ok = new KeyboardEvent("keydown", { code: "ArrowDown", altKey: true });
    expect(canHandleDifferenceShortcut(ok)).toBe(true);

    useUi.setState({ settingsOpen: true });
    expect(canHandleDifferenceShortcut(ok)).toBe(false);
    useUi.setState({ settingsOpen: false });

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.appendChild(dialog);
    expect(canHandleDifferenceShortcut(ok)).toBe(false);
  });

  it("derives direction with Num Lock-off keypad normalization and registry keys", () => {
    expect(
      matchDifferenceNavDirection(
        new KeyboardEvent("keydown", { code: "Numpad8", key: "ArrowUp", altKey: true }),
      ),
    ).toBe(-1);
    expect(
      matchDifferenceNavDirection(
        new KeyboardEvent("keydown", { code: "Numpad2", key: "ArrowDown", altKey: true }),
      ),
    ).toBe(1);
    expect(
      matchDifferenceNavDirection(new KeyboardEvent("keydown", { code: "ArrowDown" })),
    ).toBeNull();
    expect(differenceNavStepKeys(-1)).toEqual({ alt: true, code: "ArrowUp" });
    expect(differenceNavStepKeys(1)).toEqual({ alt: true, code: "ArrowDown" });
  });
});
