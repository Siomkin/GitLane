import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "./popover";

function DemoPopover() {
  return (
    <div className="gp-root">
      <button type="button">Outside</button>
      <Popover>
        <PopoverTrigger>Open popover</PopoverTrigger>
        <PopoverContent>
          <PopoverHeader>
            <PopoverTitle>Details</PopoverTitle>
            <PopoverDescription>Extra context</PopoverDescription>
          </PopoverHeader>
          <PopoverClose>Done</PopoverClose>
        </PopoverContent>
      </Popover>
    </div>
  );
}

describe("Popover", () => {
  it("opens on trigger click, portals into .gp-root, and closes via trigger or PopoverClose", async () => {
    render(<DemoPopover />);
    const trigger = screen.getByRole("button", { name: "Open popover" });
    expect(screen.queryByRole("dialog", { name: "Details" })).not.toBeInTheDocument();

    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Details" });
    expect(dialog).toHaveAttribute("data-slot", "popover-content");
    expect(dialog).toHaveClass("z-40");
    expect(dialog.parentElement).toHaveAttribute("data-slot", "popover-positioner");
    expect(dialog.parentElement).toHaveClass("z-40");
    expect(dialog.closest(".gp-root")).not.toBeNull();
    expect(screen.getByText("Extra context")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Details" })).not.toBeInTheDocument());

    fireEvent.click(trigger);
    await screen.findByRole("dialog", { name: "Details" });
    fireEvent.click(trigger);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Details" })).not.toBeInTheDocument());
  });

  it("dismisses on Escape and on outside press", async () => {
    render(<DemoPopover />);
    const trigger = screen.getByRole("button", { name: "Open popover" });

    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Details" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Details" })).not.toBeInTheDocument());

    fireEvent.click(trigger);
    await screen.findByRole("dialog", { name: "Details" });
    const outside = screen.getByRole("button", { name: "Outside" });
    fireEvent.pointerDown(outside);
    fireEvent.mouseDown(outside);
    fireEvent.pointerUp(outside);
    fireEvent.mouseUp(outside);
    fireEvent.click(outside);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Details" })).not.toBeInTheDocument());
  });

  it("portals an initially open popover into .gp-root after commit", async () => {
    render(
      <div className="gp-root">
        <Popover defaultOpen>
          <PopoverTrigger>Open popover</PopoverTrigger>
          <PopoverContent>
            <PopoverTitle>Initial</PopoverTitle>
          </PopoverContent>
        </Popover>
      </div>,
    );
    const dialog = await screen.findByRole("dialog", { name: "Initial" });
    expect(dialog.closest(".gp-root")).not.toBeNull();
  });
});
