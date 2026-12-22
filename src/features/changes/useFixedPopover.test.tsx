import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFixedPopover } from "./useFixedPopover";

function TestPopover({ placement }: { placement: "up" | "down" }) {
  const { ref, menuRef, menuStyle, toggle, portal } = useFixedPopover({
    align: "right",
    placement,
  });
  return (
    <div ref={ref}>
      <button type="button" onClick={toggle}>
        Trigger
      </button>
      {portal(() => (
        <div ref={menuRef} data-testid="popover-menu" style={menuStyle}>
          Menu content
        </div>
      ))}
    </div>
  );
}

describe("useFixedPopover dynamic resizing", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("closes on Escape, but not on the Escape that cancels an IME composition", () => {
    render(<TestPopover placement="down" />);
    fireEvent.click(screen.getByRole("button", { name: "Trigger" }));
    fireEvent.keyDown(document, { key: "Escape", keyCode: 229 });
    expect(screen.getByTestId("popover-menu")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("popover-menu")).not.toBeInTheDocument();
  });

  it("preserves bottom anchoring and clamps an upward-opening menu when it expands after opening", () => {
    const origInnerHeight = window.innerHeight;
    const origInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });

    let resizeCallback: ResizeObserverCallback | null = null;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    }
    vi.stubGlobal("ResizeObserver", MockResizeObserver);

    let menuHeight = 160;
    const origGetRect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.tagName === "BUTTON") {
        // Trigger near the bottom of the 600px viewport.
        return new DOMRect(600, 540, 80, 32);
      }
      if (this.dataset.testid === "popover-menu") {
        return new DOMRect(0, 0, 240, menuHeight);
      }
      return origGetRect.call(this);
    });

    try {
      render(<TestPopover placement="up" />);
      fireEvent.click(screen.getByRole("button", { name: "Trigger" }));

      const menu = screen.getByTestId("popover-menu");
      // Opens upward with bottom anchoring: 600 - 540 + 6 = 66px.
      expect(Number.parseFloat(menu.style.bottom)).toBe(66);
      expect(menu.style.top).toBe("");

      // Menu expands asynchronously (e.g. model list finishes loading) to 560px tall.
      // Without clamping, top edge would be 600 - 66 - 560 = -26px (off the top).
      menuHeight = 560;
      act(() => {
        resizeCallback?.([], {} as ResizeObserver);
      });

      // Clamped so top edge stays at the 8px viewport margin: maxBottom = 600 - 560 - 8 = 32px.
      expect(Number.parseFloat(menu.style.bottom)).toBe(32);
      expect(menu.style.top).toBe("");
    } finally {
      Object.defineProperty(window, "innerHeight", { configurable: true, value: origInnerHeight });
      Object.defineProperty(window, "innerWidth", { configurable: true, value: origInnerWidth });
    }
  });

  it("recalculates and flips upward when a downward-opening menu expands past the bottom edge", () => {
    const origInnerHeight = window.innerHeight;
    const origInnerWidth = window.innerWidth;
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });

    let resizeCallback: ResizeObserverCallback | null = null;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    }
    vi.stubGlobal("ResizeObserver", MockResizeObserver);

    let menuHeight = 100;
    const origGetRect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.tagName === "BUTTON") {
        // Trigger at y=420: 148px below (fits 100px), 420px above.
        return new DOMRect(600, 420, 80, 32);
      }
      if (this.dataset.testid === "popover-menu") {
        return new DOMRect(0, 0, 240, menuHeight);
      }
      return origGetRect.call(this);
    });

    try {
      render(<TestPopover placement="down" />);
      fireEvent.click(screen.getByRole("button", { name: "Trigger" }));

      const menu = screen.getByTestId("popover-menu");
      expect(Number.parseFloat(menu.style.top)).toBe(458);

      // Menu grows to 260px — no longer fits below, more room above → flips upward.
      menuHeight = 260;
      act(() => {
        resizeCallback?.([], {} as ResizeObserver);
      });

      expect(Number.parseFloat(menu.style.bottom)).toBe(186);
      expect(menu.style.top).toBe("");
    } finally {
      Object.defineProperty(window, "innerHeight", { configurable: true, value: origInnerHeight });
      Object.defineProperty(window, "innerWidth", { configurable: true, value: origInnerWidth });
    }
  });
});
