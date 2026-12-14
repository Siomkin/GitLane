import { useRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDismiss, type DismissReason } from "./useDismiss";

function Harness({ open, onClose }: { open: boolean; onClose: (reason: DismissReason) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, onClose, ref);
  return (
    <div>
      <div ref={ref}>
        <button type="button">Inside</button>
      </div>
      <button type="button">Outside</button>
    </div>
  );
}

describe("useDismiss", () => {
  it("reports outside, escape (stopping propagation), and blur reasons while open", () => {
    const onClose = vi.fn();
    const windowKeyDown = vi.fn();
    window.addEventListener("keydown", windowKeyDown);

    try {
      const { rerender } = render(<Harness open onClose={onClose} />);

      fireEvent.mouseDown(screen.getByRole("button", { name: "Inside" }));
      expect(onClose).not.toHaveBeenCalled();

      fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
      expect(onClose).toHaveBeenLastCalledWith("outside");

      fireEvent.keyDown(document, { key: "Escape" });
      expect(onClose).toHaveBeenLastCalledWith("escape");
      expect(windowKeyDown).not.toHaveBeenCalled();

      fireEvent.blur(window);
      expect(onClose).toHaveBeenLastCalledWith("blur");

      // No-ops when closed.
      onClose.mockClear();
      rerender(<Harness open={false} onClose={onClose} />);
      fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
      fireEvent.keyDown(document, { key: "Escape" });
      fireEvent.blur(window);
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", windowKeyDown);
    }
  });
});
