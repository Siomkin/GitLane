import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ownsArrowKeys, useHunkNavigation } from "./useHunkNavigation";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("ownsArrowKeys", () => {
  it("recognizes text fields, contenteditable and the terminal host", () => {
    for (const tag of ["input", "textarea", "select"]) {
      const el = document.createElement(tag);
      document.body.appendChild(el);
      expect(ownsArrowKeys(el)).toBe(true);
    }
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.appendChild(editable);
    expect(ownsArrowKeys(editable)).toBe(true);
    const terminal = document.createElement("div");
    terminal.setAttribute("data-terminal-host", "");
    document.body.appendChild(terminal);
    expect(ownsArrowKeys(terminal)).toBe(true);
    expect(ownsArrowKeys(document.createElement("div"))).toBe(false);
    expect(ownsArrowKeys(null)).toBe(false);
  });
});

describe("useHunkNavigation", () => {
  it("steps and wraps across hunks, tracking a fresh request id", () => {
    const { result } = renderHook(() => useHunkNavigation("diff", 3));
    expect(result.current.index).toBeNull();
    expect(result.current.focus).toBeNull();

    act(() => result.current.step(1));
    expect(result.current.index).toBe(0);
    expect(result.current.focus).toEqual({ hunkIndex: 0, requestId: 1 });

    act(() => result.current.step(1));
    expect(result.current.index).toBe(1);
    act(() => result.current.step(1));
    expect(result.current.index).toBe(2);
    act(() => result.current.step(1));
    expect(result.current.index).toBe(0);
    expect(result.current.focus).toEqual({ hunkIndex: 0, requestId: 4 });

    act(() => result.current.step(-1));
    expect(result.current.index).toBe(2);
  });

  it("resets when the diff key changes and clamps out-of-range positions", () => {
    const { result, rerender } = renderHook(
      ({ key, count }) => useHunkNavigation(key, count),
      { initialProps: { key: "a", count: 3 } },
    );
    act(() => result.current.step(1));
    expect(result.current.index).toBe(0);

    rerender({ key: "b", count: 3 });
    expect(result.current.index).toBeNull();

    act(() => result.current.step(1));
    expect(result.current.index).toBe(0);
    rerender({ key: "b", count: 0 });
    expect(result.current.index).toBeNull();
    act(() => result.current.step(1));
    expect(result.current.index).toBeNull();
  });

  it("handles Alt+↑ / Alt+↓ and ignores text fields, terminals and handled events", () => {
    const { result } = renderHook(() => useHunkNavigation("diff", 3));
    fireEvent.keyDown(window, { code: "ArrowDown", altKey: true });
    expect(result.current.index).toBe(0);
    fireEvent.keyDown(window, { code: "ArrowDown", altKey: true });
    expect(result.current.index).toBe(1);
    fireEvent.keyDown(window, { code: "ArrowUp", altKey: true });
    expect(result.current.index).toBe(0);

    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.keyDown(input, { code: "ArrowDown", altKey: true });
    expect(result.current.index).toBe(0);

    const terminal = document.createElement("div");
    terminal.setAttribute("data-terminal-host", "");
    document.body.appendChild(terminal);
    fireEvent.keyDown(terminal, { code: "ArrowDown", altKey: true });
    expect(result.current.index).toBe(0);

    const handled = new KeyboardEvent("keydown", {
      code: "ArrowDown",
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    handled.preventDefault();
    window.dispatchEvent(handled);
    expect(result.current.index).toBe(0);

    fireEvent.keyDown(window, { code: "ArrowDown" });
    expect(result.current.index).toBe(0);
  });

  it("does not listen while disabled", () => {
    const { result, rerender } = renderHook(
      ({ enabled }) => useHunkNavigation("diff", 3, enabled),
      { initialProps: { enabled: false } },
    );
    fireEvent.keyDown(window, { code: "ArrowDown", altKey: true });
    expect(result.current.index).toBeNull();

    rerender({ enabled: true });
    fireEvent.keyDown(window, { code: "ArrowDown", altKey: true });
    expect(result.current.index).toBe(0);
  });

});
