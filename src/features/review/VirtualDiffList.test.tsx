import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { VirtualDiffList } from "./VirtualDiffList";

// No layout in the DOM test environment: give the list a viewport and rows a height.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.dataset.testid === "list" ? 440 : 22;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(440);
});
afterEach(() => vi.restoreAllMocks());

const rows = Array.from({ length: 1000 }, (_, i) => `row ${i}`);

it("draws only new rows on scroll, and every row when the parent re-renders", () => {
  const drawn: number[] = [];
  const list = (suffix: string) => (
    <VirtualDiffList
      rows={rows}
      getKey={(row) => row}
      testId="list"
      renderRow={(row, index) => {
        drawn.push(index);
        return row + suffix;
      }}
    />
  );
  const { rerender } = render(list(""));
  const before = new Set(drawn);
  expect(before.has(0)).toBe(true);

  drawn.length = 0;
  const scroller = screen.getByTestId("list");
  act(() => {
    scroller.scrollTop = 220;
    scroller.dispatchEvent(new Event("scroll"));
  });
  expect(drawn.length).toBeGreaterThan(0);
  expect(drawn.filter((index) => before.has(index))).toEqual([]);

  rerender(list(" edited"));
  expect(screen.getByText("row 10 edited")).toBeTruthy();
});
