import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS, useUi } from "@/store/ui";
import { GraphColumnsChecklist } from "./GraphColumnsChecklist";
import { GraphColumnsPopover } from "./GraphColumnsPopover";

beforeEach(() => {
  useUi.getState().resetGraphColumns();
});

describe("GraphColumnsChecklist", () => {
  it("renders all six columns with the default checked states", () => {
    render(<GraphColumnsChecklist variant="menu" />);

    expect(screen.getByRole("menuitemcheckbox", { name: "Branch / Tag" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByRole("menuitemcheckbox", { name: "Graph" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("menuitemcheckbox", { name: "Commit message" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("menuitemcheckbox", { name: "Author" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByRole("menuitemcheckbox", { name: "Date / Time" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("menuitemcheckbox", { name: "SHA" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("toggles multiple columns immediately and disables unchecking the last visible column", () => {
    render(<GraphColumnsChecklist variant="menu" />);

    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Author" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "SHA" }));
    expect(useUi.getState().graphColumns.author).toBe(true);
    expect(useUi.getState().graphColumns.sha).toBe(true);

    // Uncheck until only Commit message remains
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Author" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "SHA" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Graph" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Date / Time" }));

    const msgItem = screen.getByRole("menuitemcheckbox", { name: "Commit message" });
    expect(msgItem).toBeDisabled();
    fireEvent.click(msgItem);
    expect(useUi.getState().graphColumns.message).toBe(true);
  });

  it("resets customized columns back to defaults", () => {
    useUi.getState().toggleGraphColumn("branchTag");
    useUi.getState().toggleGraphColumn("sha");
    render(<GraphColumnsChecklist variant="menu" />);

    fireEvent.click(screen.getByRole("menuitem", { name: "Reset to default" }));
    expect(useUi.getState().graphColumns).toEqual(DEFAULT_GRAPH_COLUMNS);
  });

  it("keeps Reset enabled when visibility is default but a column width was customized", () => {
    useUi.getState().setGraphColumnWidth("date", DEFAULT_GRAPH_COLUMN_WIDTHS.date + 16);
    render(<GraphColumnsChecklist variant="menu" />);

    const resetBtn = screen.getByRole("menuitem", { name: "Reset to default" });
    expect(resetBtn).not.toBeDisabled();
    fireEvent.click(resetBtn);
    expect(useUi.getState().graphColumnWidths.date).toBe(DEFAULT_GRAPH_COLUMN_WIDTHS.date);
  });

  it("toggles Show time, disables it while Date / Time is hidden, and resets it to default", () => {
    render(<GraphColumnsChecklist variant="menu" />);

    const showTimeItem = screen.getByRole("menuitemcheckbox", { name: "Show time" });
    expect(showTimeItem).toHaveAttribute("aria-checked", "false");
    expect(showTimeItem).not.toBeDisabled();

    fireEvent.click(showTimeItem);
    expect(useUi.getState().graphDateShowTime).toBe(true);
    expect(showTimeItem).toHaveAttribute("aria-checked", "true");

    // Reset stays enabled when only Show time differs from default.
    const resetBtn = screen.getByRole("menuitem", { name: "Reset to default" });
    expect(resetBtn).not.toBeDisabled();

    // Unchecking Date / Time disables Show time so it cannot be toggled while hidden.
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Date / Time" }));
    expect(showTimeItem).toBeDisabled();
    fireEvent.click(showTimeItem);
    expect(useUi.getState().graphDateShowTime).toBe(true);

    // Re-enabling Date / Time re-enables Show time, and Reset turns it back off.
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Date / Time" }));
    expect(showTimeItem).not.toBeDisabled();
    fireEvent.click(resetBtn);
    expect(useUi.getState().graphDateShowTime).toBe(false);
    expect(resetBtn).toBeDisabled();
  });
});

describe("GraphColumnsPopover", () => {
  it("opens from the neutral toolbar button, stays open across toggles, and closes on Escape", () => {
    useUi.getState().toggleGraphColumn("author");
    render(<GraphColumnsPopover />);

    const trigger = screen.getByRole("button", { name: "Customize columns" });
    // Neutral button even when non-default columns are active (no indicator dot/badge).
    expect(trigger.querySelector("span")).toBeNull();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "SHA" }));
    expect(useUi.getState().graphColumns.sha).toBe(true);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
