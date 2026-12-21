import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Resizer } from "./Resizer";

describe("Resizer", () => {
  it("reports drag movement as incremental deltas", () => {
    const onResize = vi.fn();
    render(<Resizer onResize={onResize} />);

    fireEvent.mouseDown(screen.getByRole("separator", { name: "Resize panels" }), {
      clientX: 200,
    });
    fireEvent.mouseMove(window, { clientX: 212 });
    fireEvent.mouseMove(window, { clientX: 205 });

    expect(onResize.mock.calls).toEqual([[12], [-7]]);

    fireEvent.mouseUp(window);
    fireEvent.mouseMove(window, { clientX: 230 });
    expect(onResize).toHaveBeenCalledTimes(2);
  });

  it("supports keyboard resizing while focused", () => {
    const onResize = vi.fn();
    render(<Resizer onResize={onResize} />);

    const separator = screen.getByRole("separator", { name: "Resize panels" });
    expect(separator).toHaveAttribute("aria-orientation", "vertical");
    expect(separator).toHaveAttribute("title", "Drag to resize");

    fireEvent.keyDown(separator, { key: "ArrowLeft" });
    fireEvent.keyDown(separator, { key: "ArrowRight" });
    fireEvent.keyDown(separator, { key: "Escape" });

    expect(onResize.mock.calls).toEqual([[-16], [16]]);
  });

  it("omits the collapse button when collapseAction is not provided", () => {
    render(<Resizer onResize={vi.fn()} />);
    expect(screen.getByRole("separator")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("renders a top-aligned hover-reveal collapse button that does not initiate a resize drag", () => {
    const onResize = vi.fn();
    const onCollapse = vi.fn();
    render(
      <Resizer
        onResize={onResize}
        collapseAction={{
          onClick: onCollapse,
          label: "Collapse inspector panel",
          direction: "right",
        }}
      />,
    );

    const btn = screen.getByRole("button", { name: "Collapse inspector panel" });
    expect(btn.className).toContain("opacity-0");
    expect(btn.className).toContain("group-hover:delay-150");
    expect(btn.className).toContain("focus-visible:opacity-100");

    // Clicking the collapse button triggers collapse without starting a resize drag.
    fireEvent.mouseDown(btn, { clientX: 200 });
    fireEvent.mouseMove(window, { clientX: 160 });
    fireEvent.mouseUp(window);
    fireEvent.click(btn);

    expect(onResize).not.toHaveBeenCalled();
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it("hides the collapse button while actively dragging the separator", () => {
    const onResize = vi.fn();
    render(
      <Resizer
        onResize={onResize}
        collapseAction={{
          onClick: vi.fn(),
          label: "Collapse inspector panel",
          direction: "right",
        }}
      />,
    );

    const separator = screen.getByRole("separator");
    const btn = screen.getByRole("button", { name: "Collapse inspector panel" });

    fireEvent.mouseDown(separator, { clientX: 200 });
    expect(btn.className).toContain("pointer-events-none");

    fireEvent.mouseMove(window, { clientX: 220 });
    expect(onResize).toHaveBeenCalledWith(20);

    fireEvent.mouseUp(window);
    expect(btn.className).not.toContain("pointer-events-none");
  });
});
