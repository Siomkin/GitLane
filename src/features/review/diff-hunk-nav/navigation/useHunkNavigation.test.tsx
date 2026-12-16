import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useUi } from "@/store/ui";
import { useHunkNavigation } from "./useHunkNavigation";

afterEach(() => {
  document.body.innerHTML = "";
  useUi.setState({ settingsOpen: false });
});

describe("useHunkNavigation", () => {
  it("steps and wraps across hunks, tracking a fresh request id", () => {
    const { result } = renderHook(() => useHunkNavigation("diff", 3));
    expect(result.current.index).toBeNull();
    expect(result.current.requestId).toBeNull();

    act(() => result.current.step(1));
    expect(result.current.index).toBe(0);
    expect(result.current.requestId).toBe(1);

    act(() => result.current.step(1));
    expect(result.current.index).toBe(1);
    act(() => result.current.step(1));
    expect(result.current.index).toBe(2);
    act(() => result.current.step(1));
    expect(result.current.index).toBe(0);
    expect(result.current.requestId).toBe(4);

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
    expect(result.current.requestId).toBeNull();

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

  it("stands down while a store overlay or aria-modal dialog is open", () => {
    const { result } = renderHook(() => useHunkNavigation("diff", 3));

    useUi.setState({ settingsOpen: true });
    fireEvent.keyDown(window, { code: "ArrowDown", altKey: true });
    expect(result.current.index).toBeNull();
    useUi.setState({ settingsOpen: false });

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    const button = document.createElement("button");
    dialog.appendChild(button);
    document.body.appendChild(dialog);
    button.focus();

    fireEvent.keyDown(button, { code: "ArrowDown", altKey: true });
    expect(result.current.index).toBeNull();

    dialog.remove();
    fireEvent.keyDown(window, { code: "ArrowDown", altKey: true });
    expect(result.current.index).toBe(0);
  });

  it("navigates backward on Alt+Numpad8 (Num Lock off) and forward on Alt+Numpad2", () => {
    const { result } = renderHook(() => useHunkNavigation("diff", 3));

    fireEvent.keyDown(window, { code: "Numpad8", key: "ArrowUp", altKey: true });
    expect(result.current.index).toBe(2);

    fireEvent.keyDown(window, { code: "Numpad8", key: "ArrowUp", altKey: true });
    expect(result.current.index).toBe(1);

    fireEvent.keyDown(window, { code: "Numpad2", key: "ArrowDown", altKey: true });
    expect(result.current.index).toBe(2);
  });
});
