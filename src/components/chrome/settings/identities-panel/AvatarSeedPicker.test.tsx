import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useUi } from "@/store/ui";
import { AvatarSeedPicker } from "./AvatarSeedPicker";

describe("AvatarSeedPicker", () => {
  afterEach(() => {
    useUi.setState({
      commitAvatarStyle: "initials",
      commitAvatarSeed: "",
      identityAvatarSeeds: {},
    });
  });

  it("opens a popover, edits/randomizes/resets a per-identity seed, and stops mousedown propagation", async () => {
    useUi.setState({ commitAvatarStyle: "lorelei" });
    const onOutsideMouseDown = vi.fn();
    document.addEventListener("mousedown", onOutsideMouseDown);

    try {
      render(<AvatarSeedPicker email="Alice@Example.com" name="Alice" />);
      const trigger = screen.getByRole("button", { name: "Seed" });
      fireEvent.click(trigger);

      const input = screen.getByRole("textbox", { name: "Custom avatar seed" });
      fireEvent.mouseDown(input);
      expect(onOutsideMouseDown).not.toHaveBeenCalled();

      await waitFor(() => {
        const previewImg = screen.getByTestId("avatar-seed-preview").querySelector("img");
        expect(previewImg?.getAttribute("src")?.startsWith("data:image/svg+xml")).toBe(true);
      });

      fireEvent.change(input, { target: { value: "my-look" } });
      expect(useUi.getState().identityAvatarSeeds).toEqual({
        "alice@example.com": "my-look",
      });

      fireEvent.click(screen.getByRole("button", { name: "Randomize avatar seed" }));
      expect(useUi.getState().identityAvatarSeeds["alice@example.com"]).toMatch(/^[0-9a-f]{8}$/);

      fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));
      expect(useUi.getState().identityAvatarSeeds).toEqual({});
    } finally {
      document.removeEventListener("mousedown", onOutsideMouseDown);
    }
  });

  it("shows a brief note when the active avatar style is Initials", () => {
    useUi.setState({ commitAvatarStyle: "initials" });
    render(<AvatarSeedPicker email="alice@example.com" name="Alice" />);
    fireEvent.click(screen.getByRole("button", { name: "Seed" }));
    expect(
      screen.getByText(
        "Takes effect when a procedural avatar style is selected in General → Commit nodes.",
      ),
    ).toBeInTheDocument();
  });

  it("preserves spaces while typing multi-word seeds and normalizes the stored value", () => {
    useUi.setState({ commitAvatarStyle: "thumbs" });
    render(<AvatarSeedPicker email="alice@example.com" name="Alice" />);
    fireEvent.click(screen.getByRole("button", { name: "Seed" }));

    const input = screen.getByRole("textbox", { name: "Custom avatar seed" });
    fireEvent.change(input, { target: { value: "my" } });
    expect(input).toHaveValue("my");
    fireEvent.change(input, { target: { value: "my " } });
    expect(input).toHaveValue("my ");
    fireEvent.change(input, { target: { value: "my avatar" } });
    expect(input).toHaveValue("my avatar");
    expect(useUi.getState().identityAvatarSeeds).toEqual({
      "alice@example.com": "my avatar",
    });
  });

  it("flips upward and clamps inside the viewport when the trigger sits near the bottom edge", () => {
    useUi.setState({ commitAvatarStyle: "thumbs" });
    const origInnerHeight = window.innerHeight;
    const origInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });

    const origGetRect = HTMLElement.prototype.getBoundingClientRect;
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.tagName === "BUTTON") {
          return new DOMRect(650, 560, 70, 32);
        }
        if (this.className?.includes("z-[90]")) {
          return new DOMRect(0, 0, 280, 220);
        }
        return origGetRect.call(this);
      });

    try {
      render(<AvatarSeedPicker email="alice@example.com" name="Alice" />);
      fireEvent.click(screen.getByRole("button", { name: "Seed" }));

      const popover = screen
        .getByRole("textbox", { name: "Custom avatar seed" })
        .closest(".fixed") as HTMLElement;
      expect(popover).not.toBeNull();
      // Flipped upward above the trigger (600 - 560 + 6 = 46px from bottom) and clamped horizontally inside 800px.
      expect(Number.parseFloat(popover.style.bottom)).toBe(46);
      expect(popover.style.top).toBe("");
      expect(Number.parseFloat(popover.style.left)).toBe(440);
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, "innerHeight", { configurable: true, value: origInnerHeight });
      Object.defineProperty(window, "innerWidth", { configurable: true, value: origInnerWidth });
    }
  });
});
