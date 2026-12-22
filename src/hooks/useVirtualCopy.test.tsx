import { cleanup, createEvent, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VirtualLines } from "@/components/ui/VirtualLines";

const lines = Array.from({ length: 5000 }, (_, i) => `line-${i + 1}`);

const view = (runs: string[][] = [lines]) =>
  render(
    <div data-testid="scroller" style={{ overflowY: "auto" }}>
      {runs.map((run, k) => (
        <VirtualLines key={k} lines={run} lineHeight={20}>
          {(i) => (
            <div>
              <span>{i + 1}</span>
              <span data-code>{run[i]}</span>
            </div>
          )}
        </VirtualLines>
      ))}
      <input aria-label="field" />
    </div>,
  );

const code = (root: HTMLElement, index: number) =>
  root.querySelector(`[data-index="${index}"] [data-code]`)?.firstChild as Text;

/** The text our handler put on the clipboard, or null if it left it to the browser. */
function copy(target: Element = document.body): string | null {
  const setData = vi.fn();
  const event = createEvent.copy(target, { clipboardData: { setData } });
  fireEvent(target, event);
  return event.defaultPrevented ? setData.mock.calls[0][1] : null;
}

const select = (from: Text, fromOffset: number, to: Text, toOffset: number) => {
  document.getSelection()?.setBaseAndExtent(from, fromOffset, to, toOffset);
  fireEvent(document, new Event("selectionchange"));
};

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
  cleanup();
  document.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
});

describe("useVirtualCopy", () => {
  it("copies every line of a selection whose start scrolled out of range", async () => {
    const { container, getByTestId } = view();
    const start = code(container, 2);
    select(start, 0, start, 3);
    const scroller = getByTestId("scroller");
    // There is no layout here: the content sits above the scroller by its offset.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { top: this === scroller ? 0 : -scroller.scrollTop, height: 20 } as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(100_000);
    scroller.scrollTop = 1000 * 20;
    fireEvent.scroll(scroller);
    await waitFor(() => expect(code(container, 1000)).toBeDefined());
    // The row the selection starts in stays, its neighbours do not.
    expect(code(container, 2)).toBe(start);
    expect(container.querySelector('[data-index="4"]')).toBeNull();

    select(start, 5, code(container, 1000), 4);
    const copied = copy()?.split("\n");
    expect(copied).toHaveLength(999);
    expect(copied?.[0]).toBe("3");
    expect(copied?.[1]).toBe("line-4");
    expect(copied?.[998]).toBe("line");
  });

  it("leaves a selection that is fully in the page to the browser", () => {
    const { container } = view();
    select(code(container, 1), 0, code(container, 3), 2);
    expect(copy()).toBeNull();
  });

  it("selects and copies the whole clicked view with select-all", () => {
    const { container } = view([lines, ["between"], lines]);
    fireEvent.pointerDown(code(container, 0).parentElement as Element);
    expect(fireEvent.keyDown(document.body, { key: "a", code: "KeyA", metaKey: true })).toBe(false);
    expect(copy()).toBe([...lines, "between", ...lines].join("\n"));
    // Clicking drops it again.
    document.getSelection()?.removeAllRanges();
    fireEvent.pointerDown(document.body);
    expect(copy()).toBeNull();
  });

  it("covers a list the browser's own select-all runs across", () => {
    const { container } = view();
    document.getSelection()?.selectAllChildren(container);
    expect(copy()).toBe(lines.join("\n"));
  });

  it("copies a list to its end when the selection runs to the end of the page", () => {
    // The widest line is always mounted: put it first, so the mounted rows are one run.
    const run = ["x".repeat(50), ...lines.slice(1)];
    const { container } = view([run]);
    const rows = container.querySelectorAll<HTMLElement>("[data-index]");
    const last = Number(rows[rows.length - 1].dataset.index);
    expect(last).toBeLessThan(4999);
    select(code(container, 0), 0, code(container, last), 1);
    // More text follows in that row, so this is a normal selection.
    expect(copy()).toBeNull();
    select(code(container, 0), 0, code(container, last), code(container, last).length);
    expect(copy()).toBe(run.join("\n"));
  });

  it("does not take over text fields, or another letter on the same key", () => {
    const { container, getByLabelText } = view();
    fireEvent.pointerDown(code(container, 0).parentElement as Element);
    const field = getByLabelText("field");
    expect(fireEvent.keyDown(field, { key: "a", code: "KeyA", metaKey: true })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "q", code: "KeyA", metaKey: true })).toBe(true);
    document.getSelection()?.selectAllChildren(container);
    expect(copy(field)).toBeNull();
  });
});
