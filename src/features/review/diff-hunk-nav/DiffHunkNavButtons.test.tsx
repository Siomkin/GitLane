import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DiffHunkNavButtons } from "./DiffHunkNavButtons";

describe("DiffHunkNavButtons", () => {
  it("renders previous / next buttons with shortcut key-cap hints and steps", () => {
    const onStep = vi.fn();
    render(<DiffHunkNavButtons onStep={onStep} />);

    expect(screen.getByRole("group", { name: "Difference navigation" })).toBeInTheDocument();
    const previous = screen.getByRole("button", { name: "Previous difference" });
    const next = screen.getByRole("button", { name: "Next difference" });
    expect(previous).toHaveAttribute("title", expect.stringContaining("Alt+↑"));
    expect(next).toHaveAttribute("title", expect.stringContaining("Alt+↓"));
    expect(previous).toHaveTextContent("Alt");
    expect(previous).toHaveTextContent("↑");
    expect(next).toHaveTextContent("↓");

    fireEvent.click(previous);
    fireEvent.click(next);
    expect(onStep.mock.calls).toEqual([[-1], [1]]);
  });

  it("disables both buttons when there are no hunks", () => {
    const onStep = vi.fn();
    render(<DiffHunkNavButtons onStep={onStep} disabled />);
    const previous = screen.getByRole("button", { name: "Previous difference" });
    const next = screen.getByRole("button", { name: "Next difference" });
    expect(previous).toBeDisabled();
    expect(next).toBeDisabled();
    fireEvent.click(previous);
    fireEvent.click(next);
    expect(onStep).not.toHaveBeenCalled();
  });
});
