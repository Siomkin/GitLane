import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DIALOG_LAYER, ModalFrame } from "@/components/chrome/overlays/dialogs/frame";
import { useUi } from "@/store/ui";
import { IDENTITY_COLORS } from "@/lib/identityColor";
import { GraphColorPicker } from "./GraphColorPicker";

afterEach(() => {
  useUi.setState({ identityColors: {} });
});

describe("GraphColorPicker", () => {
  it("opens on click, then pins a preset colour for the email", async () => {
    const user = userEvent.setup();
    render(<GraphColorPicker email="Jane@Example.com" />);

    expect(screen.queryByRole("button", { name: /^Use #/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /colour/i }));

    // The popover must sit above the Settings modal (z-[80]); it portals into
    // `.gp-root` beside the modal, so a lower z-index hides it behind it.
    expect(screen.getByRole("dialog", { name: "Graph colour" }).parentElement).toHaveClass("z-[90]");

    const swatch = IDENTITY_COLORS[3];
    await user.click(screen.getByRole("button", { name: `Use ${swatch}` }));
    // Stored under the normalized (lower-cased) email.
    expect(useUi.getState().identityColors).toEqual({ "jane@example.com": swatch });
  });

  it("keeps the surrounding dialog open when a swatch is pressed or Escape closes the popover", async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    render(
      <ModalFrame z={DIALOG_LAYER.Top} label="Settings" onDismiss={onDismiss}>
        <GraphColorPicker email="jane@example.com" />
      </ModalFrame>,
    );
    await user.click(screen.getByRole("button", { name: /colour/i }));

    const swatch = IDENTITY_COLORS[1];
    await user.click(screen.getByRole("button", { name: `Use ${swatch}` }));
    expect(useUi.getState().identityColors).toEqual({ "jane@example.com": swatch });

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Graph colour" })).not.toBeInTheDocument();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("accepts a custom colour and resets to default", async () => {
    const user = userEvent.setup();
    render(<GraphColorPicker email="jane@example.com" />);
    await user.click(screen.getByRole("button", { name: /colour/i }));

    fireEvent.change(screen.getByLabelText("Custom colour"), { target: { value: "#abcdef" } });
    expect(useUi.getState().identityColors).toEqual({ "jane@example.com": "#abcdef" });

    await user.click(screen.getByRole("button", { name: /reset to default/i }));
    expect(useUi.getState().identityColors).toEqual({});
  });
});
