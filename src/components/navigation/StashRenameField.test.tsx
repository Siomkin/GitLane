import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StashRenameField, splitStashMessage } from "./StashRenameField";

describe("splitStashMessage", () => {
  it("strips WIP on and On prefixes into a fixed On <branch>: lead-in", () => {
    expect(splitStashMessage("WIP on main: 1a2b3c4 Fix header")).toEqual({
      prefix: "On main:",
      name: "1a2b3c4 Fix header",
    });
    expect(splitStashMessage("On feature/login: half done")).toEqual({
      prefix: "On feature/login:",
      name: "half done",
    });
    expect(splitStashMessage("custom label without branch")).toEqual({
      prefix: null,
      name: "custom label without branch",
    });
  });
});

describe("StashRenameField", () => {
  it("renders fixed branch prefix and pre-selects the editable name", () => {
    render(
      <StashRenameField
        message="WIP on main: 1a2b3c4 Fix header"
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByText("On main:")).toBeInTheDocument();
    const input = screen.getByRole("textbox", { name: "Rename stash" }) as HTMLInputElement;
    expect(input.value).toBe("1a2b3c4 Fix header");
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe("1a2b3c4 Fix header".length);
  });

  it("saves trimmed text on Enter when changed and becomes read-only while saving", async () => {
    let resolveSave!: () => void;
    const onSave = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const onCancel = vi.fn();
    render(
      <StashRenameField
        message="WIP on main: 1a2b3c4 Fix header"
        onSave={onSave}
        onCancel={onCancel}
      />,
    );

    const input = screen.getByRole("textbox", { name: "Rename stash" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "  login refactor  " } });
    // Enter and Escape belong to the IME while composing.
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(input, { key: "Escape", keyCode: 229 });
    expect(onSave).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSave).toHaveBeenCalledWith("login refactor");
    expect(input).toHaveAttribute("readonly");
    // Blur / Escape while saving must not cancel.
    fireEvent.blur(input);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();

    await act(async () => {
      resolveSave();
    });
    expect(input).not.toHaveAttribute("readonly");
  });

  it("cancels on Escape without saving", () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    render(
      <StashRenameField message="On main: old" onSave={onSave} onCancel={onCancel} />,
    );

    const input = screen.getByRole("textbox", { name: "Rename stash" });
    fireEvent.change(input, { target: { value: "new name" } });
    fireEvent.keyDown(input, { key: "Escape" });

    expect(onSave).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("cancels on blur without saving", () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    render(
      <StashRenameField message="On main: old" onSave={onSave} onCancel={onCancel} />,
    );

    const input = screen.getByRole("textbox", { name: "Rename stash" });
    fireEvent.change(input, { target: { value: "new name" } });
    fireEvent.blur(input);

    expect(onSave).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("cancels without saving when Enter is pressed with an empty or unchanged name", () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    const { unmount } = render(
      <StashRenameField message="On main: keep me" onSave={onSave} onCancel={onCancel} />,
    );

    const input = screen.getByRole("textbox", { name: "Rename stash" });
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSave).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);

    unmount();
    onCancel.mockClear();

    render(<StashRenameField message="On main: keep me" onSave={onSave} onCancel={onCancel} />);
    const input2 = screen.getByRole("textbox", { name: "Rename stash" });
    fireEvent.keyDown(input2, { key: "Enter" });
    expect(onSave).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
