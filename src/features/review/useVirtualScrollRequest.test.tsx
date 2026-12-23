import { StrictMode } from "react";
import { renderHook } from "@testing-library/react";
import type { Virtualizer } from "@tanstack/react-virtual";
import { expect, it, vi } from "vitest";
import { useVirtualScrollRequest } from "./useVirtualScrollRequest";

const setup = (wrapper?: typeof StrictMode) => {
  const scrollToIndex = vi.fn();
  const virtualizer = { scrollToIndex } as unknown as Virtualizer<Element, Element>;
  const { rerender } = renderHook(
    ({ index, requestKey }) => useVirtualScrollRequest(virtualizer, index, requestKey),
    { initialProps: { index: 600, requestKey: 1 }, wrapper },
  );
  return { scrollToIndex, rerender };
};

it("asks again after a StrictMode remount, which drops the virtualizer's scroll", () => {
  const { scrollToIndex } = setup(StrictMode);
  expect(scrollToIndex).toHaveBeenCalledTimes(2);
  expect(scrollToIndex).toHaveBeenLastCalledWith(600, { align: "center" });
});

it("scrolls once per request key, even when the row index shifts", () => {
  const { scrollToIndex, rerender } = setup();
  rerender({ index: 620, requestKey: 1 });
  expect(scrollToIndex).toHaveBeenCalledTimes(1);
  rerender({ index: 620, requestKey: 2 });
  expect(scrollToIndex).toHaveBeenCalledTimes(2);
});
