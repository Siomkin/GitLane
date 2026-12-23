import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DIALOG_LAYER, ModalFrame } from "@/components/chrome/overlays/dialogs/frame";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "./menu";
import { PointMenu } from "./PointMenu";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

const item = (name: string) => screen.getByRole("menuitem", { name });

function Demo({ onPick = () => {} }: { onPick?: (name: string) => void }) {
  return (
    <div className="gp-root">
      <Menu>
        <MenuTrigger>Open</MenuTrigger>
        <MenuContent>
          <MenuItem onClick={() => onPick("Copy")}>Copy</MenuItem>
          <MenuItem disabled onClick={() => onPick("Merge")}>
            Merge
          </MenuItem>
          <MenuItem onClick={() => onPick("Rebase")}>Rebase</MenuItem>
        </MenuContent>
      </Menu>
      <button type="button" onClick={() => onPick("row")}>
        Row
      </button>
    </div>
  );
}

describe("Menu", () => {
  it("moves with arrows, Home/End and type-ahead, wraps, and runs the item once", async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Demo onPick={onPick} />);
    screen.getByRole("button", { name: "Open" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("menu").closest(".gp-root")).not.toBeNull();
    expect(item("Copy")).toHaveFocus();

    await user.keyboard("{ArrowUp}");
    expect(item("Rebase")).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(item("Copy")).toHaveFocus();
    await user.keyboard("{End}");
    expect(item("Rebase")).toHaveFocus();
    await user.keyboard("{Home}");
    expect(item("Copy")).toHaveFocus();
    await user.keyboard("r");
    expect(item("Rebase")).toHaveFocus();
    expect(onPick).not.toHaveBeenCalled();

    await user.keyboard("{Enter}");
    expect(onPick.mock.calls).toEqual([["Rebase"]]);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("reaches a disabled item but never runs it", async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Demo onPick={onPick} />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(item("Merge")).toHaveFocus();
    expect(item("Merge")).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Enter}");
    await user.click(item("Merge"));
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("returns focus to the trigger on Escape and closes when the window loses focus", async () => {
    const user = userEvent.setup();
    render(<Demo />);
    const trigger = screen.getByRole("button", { name: "Open" });
    await user.click(trigger);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    fireEvent.blur(window);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("absorbs the press that dismisses it, and only that press", async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Demo onPick={onPick} />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.click(screen.getByRole("button", { name: "Row" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(onPick).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Row" }));
    expect(onPick).toHaveBeenCalledTimes(1);
  });
});

describe("PointMenu", () => {
  function Host() {
    const [menu, setMenu] = useState(false);
    const [dialog, setDialog] = useState(false);
    return (
      <>
        <button type="button" onContextMenu={() => setMenu(true)}>
          Row
        </button>
        {menu && (
          <PointMenu x={10} y={10} onClose={() => setMenu(false)}>
            <MenuItem
              closeOnClick={false}
              onClick={() => {
                setMenu(false);
                setDialog(true);
              }}
            >
              Rename…
            </MenuItem>
          </PointMenu>
        )}
        {dialog && (
          <ModalFrame z={DIALOG_LAYER.Base} label="Rename" onDismiss={() => setDialog(false)}>
            <input aria-label="Name" autoFocus />
          </ModalFrame>
        )}
      </>
    );
  }

  it("returns focus to the element focused before it opened", async () => {
    const user = userEvent.setup();
    render(<Host />);
    const row = screen.getByRole("button", { name: "Row" });
    row.focus();
    fireEvent.contextMenu(row);
    await user.keyboard("{ArrowDown}");
    expect(item("Rename…")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(row).toHaveFocus();
  });

  it("leaves focus in the dialog an item opened", async () => {
    const user = userEvent.setup();
    render(<Host />);
    const row = screen.getByRole("button", { name: "Row" });
    row.focus();
    fireEvent.contextMenu(row);
    await user.keyboard("{ArrowDown}{Enter}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Rename" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus();
  });
});

describe("Popover inside a dialog", () => {
  it("keeps Tab inside, and Escape or window blur closes only the popover", async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    render(
      <ModalFrame z={DIALOG_LAYER.Base} label="Settings" onDismiss={onDismiss}>
        <Popover>
          <PopoverTrigger>Pick</PopoverTrigger>
          <PopoverContent aria-label="Picker">
            <button type="button">One</button>
            <button type="button">Two</button>
          </PopoverContent>
        </Popover>
      </ModalFrame>,
    );
    const trigger = screen.getByRole("button", { name: "Pick" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "One" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Two" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Picker" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(onDismiss).not.toHaveBeenCalled();

    await user.keyboard("{Enter}");
    fireEvent.blur(window);
    expect(screen.queryByRole("dialog", { name: "Picker" })).not.toBeInTheDocument();
  });
});
