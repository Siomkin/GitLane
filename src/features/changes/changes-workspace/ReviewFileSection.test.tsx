import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileChange } from "@/lib/api";
import { emptyChanges } from "@/store/repo/types";
import { ReviewFileSection } from "./ReviewFileSection";

// GL-197 a11y: the header is a role="button" div (so the stage/unstage control
// can be a real nested <button> without invalid button-in-button), and both
// must be independently operable from the keyboard.

const file: FileChange = { path: "src/app.ts", status: "M", add: 1, del: 0, binary: false };

const props = {
  file,
  source: "unstaged" as const,
  checked: false,
  expanded: false,
  loading: false,
  diff: null,
  changes: emptyChanges,
};

afterEach(cleanup);

describe("ReviewFileSection header (a11y)", () => {
  it("exposes the header as a labelled button and the stage control as its own button", () => {
    render(<ReviewFileSection {...props} onHeader={() => {}} onToggle={() => {}} />);
    expect(screen.getByRole("button", { name: "Expand src/app.ts" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Stage src/app.ts" })).toBeInTheDocument();
  });

  it("activates the header from the keyboard with Enter and Space", () => {
    const onHeader = vi.fn();
    render(<ReviewFileSection {...props} onHeader={onHeader} onToggle={() => {}} />);
    const header = screen.getByRole("button", { name: "Expand src/app.ts" });
    expect(fireEvent.keyDown(header, { key: "Enter" })).toBe(false);
    expect(fireEvent.keyDown(header, { key: " " })).toBe(false);
    expect(onHeader).toHaveBeenCalledTimes(2);
  });

  it("toggling stage from the nested button does not also fire the header", () => {
    const onHeader = vi.fn();
    const onToggle = vi.fn();
    render(<ReviewFileSection {...props} onHeader={onHeader} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Stage src/app.ts" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onHeader).not.toHaveBeenCalled();
  });

  it("Enter or Space on the stage checkbox does not also toggle the header", () => {
    const onHeader = vi.fn();
    render(<ReviewFileSection {...props} onHeader={onHeader} onToggle={() => {}} />);
    const box = screen.getByRole("checkbox", { name: "Stage src/app.ts" });
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.keyDown(box, { key: " " });
    expect(onHeader).not.toHaveBeenCalled();
  });
});

describe("ReviewFileSection diff body", () => {
  it("mounts only the rows near the viewport of a very long diff", () => {
    // happy-dom has no layout, and rows are measured: give each one its height.
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(22);
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ height: 22, width: 600, top: 0, left: 0, right: 600, bottom: 22, x: 0, y: 0 } as DOMRect);
    const lines = Array.from({ length: 5000 }, (_, i) => ({
      kind: "add" as const,
      oldNo: null,
      newNo: i + 1,
      content: `line-${i + 1}`,
    }));
    const { container } = render(
      <ReviewFileSection
        {...props}
        expanded
        diff={{ ...file, truncated: false, hunks: [{ header: "@@ -0,0 +1,5000 @@", lines }] }}
        onHeader={() => {}}
        onToggle={() => {}}
      />,
    );
    expect(screen.getByText("@@ -0,0 +1,5000 @@")).toBeInTheDocument();
    expect(container.textContent).toContain("line-1");
    expect(container.textContent).not.toContain("line-5000");
    expect(container.querySelectorAll("[data-index]").length).toBeLessThan(100);
    height.mockRestore();
    rect.mockRestore();
  });
});
