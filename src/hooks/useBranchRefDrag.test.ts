import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { PointerEvent as ReactPointerEvent } from "react";
import { act, renderHook } from "@testing-library/react";
import { MenuKind, useUi } from "@/store/ui";
import type { BranchDragRef } from "@/lib/graphActions";
import { useBranchRefDrag } from "./useBranchRefDrag";

const startDrag = vi.fn();
const clearDrag = vi.fn();
const openMenu = vi.fn();

// Snapshot the real store actions up front: seed() replaces them on the singleton
// store, so restore them after each test to keep the slice clean for later tests.
const realUiSlice = {
  draggingFrom: useUi.getState().draggingFrom,
  startDrag: useUi.getState().startDrag,
  clearDrag: useUi.getState().clearDrag,
  openMenu: useUi.getState().openMenu,
};

/** Seed the ui store with mocked drag actions + a current drag source. */
function seed(draggingFrom: BranchDragRef | null) {
  useUi.setState({ draggingFrom, startDrag, clearDrag, openMenu });
}

/** Minimal stand-in for a React pointer event (button 0 = primary). */
function pointerDownProps(over: Partial<ReactPointerEvent<HTMLElement>> = {}) {
  return {
    button: 0,
    clientX: 5,
    clientY: 5,
    stopPropagation: vi.fn(),
    ...over,
  } as unknown as ReactPointerEvent<HTMLElement>;
}

/** Fire a window-level pointer event, the way a bubbling DOM gesture reaches
 * the controller's window listeners. */
function windowPointer(type: string, x: number, y: number) {
  window.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true }));
}

/** Render the hook and return its drag props, asserting it's the draggable shape. */
function draggableProps(
  refName: string,
  opts?: { kind?: "local" | "remote"; droppable?: boolean; stopPropagation?: boolean },
) {
  const { result } = renderHook(() =>
    useBranchRefDrag(refName, {
      draggable: true,
      kind: opts?.kind ?? "local",
      droppable: opts?.droppable ?? true,
      stopPropagation: opts?.stopPropagation,
    }),
  );
  const { dndProps } = result.current;
  if (!("onPointerDown" in dndProps)) throw new Error("expected draggable dndProps");
  return { dndProps };
}

afterEach(() => {
  useUi.setState(realUiSlice);
});

beforeEach(() => {
  startDrag.mockReset();
  clearDrag.mockReset();
  openMenu.mockReset();
});

describe("useBranchRefDrag", () => {
  it("is inert when not draggable (no handlers, no drop-target attributes)", () => {
    seed({ name: "feature", kind: "local" });
    const { result } = renderHook(() => useBranchRefDrag("main", { draggable: false }));
    expect(result.current).toEqual({ dndProps: { draggable: false } });
  });

  it("does not subscribe to draggingFrom or re-render when drags start and end", () => {
    useUi.setState(realUiSlice);
    let renders = 0;
    renderHook(() => {
      renders += 1;
      return useBranchRefDrag("main", { draggable: true, kind: "local", droppable: true });
    });
    expect(renders).toBe(1);

    act(() => {
      useUi.getState().startDrag({ name: "feature", kind: "local" });
    });
    expect(renders).toBe(1);

    act(() => {
      useUi.getState().clearDrag();
    });
    expect(renders).toBe(1);
  });

  it("declares itself a drop target with data attributes instead of HTML5 dnd", () => {
    // Native file drag (issue #717) disables HTML5 dnd inside the webview on
    // Windows/Linux, so the source/target contract moved onto data attributes
    // the pointer controller hit-tests. HTML5 dragging stays off.
    seed(null);
    const { dndProps } = draggableProps("origin/develop", { kind: "remote" });
    expect(dndProps.draggable).toBe(false);
    expect(dndProps["data-branch-drop-target"]).toBe("ref");
    expect(dndProps["data-target-ref-kind"]).toBe("remote");
    expect(dndProps["data-target-name"]).toBe("origin/develop");
  });

  it("onPointerDown arms the gesture; crossing the threshold starts the drag", () => {
    seed(null);
    const { dndProps } = draggableProps("main");
    dndProps.onPointerDown(pointerDownProps({ clientX: 5, clientY: 5 }));
    // Below the threshold it is still just a press.
    windowPointer("pointermove", 7, 5);
    expect(startDrag).not.toHaveBeenCalled();
    windowPointer("pointermove", 30, 5);
    expect(startDrag).toHaveBeenCalledWith({ name: "main", kind: "local" });

    // Releasing away from any target clears the drag.
    windowPointer("pointerup", 30, 5);
    expect(clearDrag).toHaveBeenCalled();
    expect(openMenu).not.toHaveBeenCalled();
  });

  it("a press that never crosses the threshold stays a click (no drag state)", () => {
    seed(null);
    const { dndProps } = draggableProps("main");
    dndProps.onPointerDown(pointerDownProps());
    windowPointer("pointermove", 8, 6);
    windowPointer("pointerup", 8, 6);
    expect(startDrag).not.toHaveBeenCalled();
    expect(clearDrag).not.toHaveBeenCalled();
  });

  it("ignores non-primary-button presses", () => {
    seed(null);
    const { dndProps } = draggableProps("main");
    dndProps.onPointerDown(pointerDownProps({ button: 2 }));
    windowPointer("pointermove", 40, 40);
    windowPointer("pointerup", 40, 40);
    expect(startDrag).not.toHaveBeenCalled();
  });

  it("honors the stopPropagation option on pointerdown", () => {
    seed(null);
    const { dndProps } = draggableProps("main", { stopPropagation: true });
    const e = pointerDownProps();
    dndProps.onPointerDown(e);
    expect(e.stopPropagation).toHaveBeenCalled();
    windowPointer("pointermove", 40, 40);
    expect(startDrag).toHaveBeenCalledWith({ name: "main", kind: "local" });
    windowPointer("pointerup", 40, 40);
  });

  it("leaves propagation alone by default", () => {
    seed(null);
    const { dndProps } = draggableProps("main");
    const e = pointerDownProps();
    dndProps.onPointerDown(e);
    expect(e.stopPropagation).not.toHaveBeenCalled();
    windowPointer("pointermove", 40, 40);
    windowPointer("pointerup", 40, 40);
  });

  it("opens the action menu with from/to when released over a ref target", () => {
    seed(null);
    const { dndProps } = draggableProps("feature");
    // The target is this hook's own element shape: another rendered ref whose
    // attributes name it. Here the drop lands on the element the hook armed
    // from is impossible (source ≠ target), so stand in a bare DOM target.
    const target = document.createElement("div");
    target.setAttribute("data-branch-drop-target", "ref");
    target.setAttribute("data-target-ref-kind", "local");
    target.setAttribute("data-target-name", "main");
    document.body.appendChild(target);

    dndProps.onPointerDown(pointerDownProps());
    windowPointer("pointermove", 40, 40);
    target.dispatchEvent(
      new PointerEvent("pointerup", { clientX: 41, clientY: 42, bubbles: true }),
    );
    target.remove();

    expect(openMenu).toHaveBeenCalledWith({
      kind: MenuKind.Action,
      state: {
        x: 41,
        y: 42,
        from: { name: "feature", kind: "local" },
        to: { kind: "local", name: "main" },
      },
    });
    // openMenu clears the drag itself; no extra clearDrag in this path.
    expect(clearDrag).not.toHaveBeenCalled();
  });

  it("drops a local branch onto a remote ref as a remote target", () => {
    seed(null);
    const { dndProps } = draggableProps("develop");
    const target = document.createElement("div");
    target.setAttribute("data-branch-drop-target", "ref");
    target.setAttribute("data-target-ref-kind", "remote");
    target.setAttribute("data-target-name", "origin/develop");
    document.body.appendChild(target);

    dndProps.onPointerDown(pointerDownProps());
    windowPointer("pointermove", 40, 40);
    target.dispatchEvent(new PointerEvent("pointerup", { clientX: 11, clientY: 22, bubbles: true }));
    target.remove();

    expect(openMenu).toHaveBeenCalledWith({
      kind: MenuKind.Action,
      state: {
        x: 11,
        y: 22,
        from: { name: "develop", kind: "local" },
        to: { kind: "remote", name: "origin/develop" },
      },
    });
    expect(clearDrag).not.toHaveBeenCalled();
  });

  it("won't raise a menu when a remote ref is dropped onto a remote ref", () => {
    // A remote target can only receive a local branch; remote→remote is inert.
    seed(null);
    const { dndProps } = draggableProps("origin/feature", { kind: "remote" });
    const target = document.createElement("div");
    target.setAttribute("data-branch-drop-target", "ref");
    target.setAttribute("data-target-ref-kind", "remote");
    target.setAttribute("data-target-name", "origin/develop");
    document.body.appendChild(target);

    dndProps.onPointerDown(pointerDownProps());
    windowPointer("pointermove", 40, 40);
    target.dispatchEvent(new PointerEvent("pointerup", { clientX: 11, clientY: 22, bubbles: true }));
    target.remove();

    expect(openMenu).not.toHaveBeenCalled();
    expect(clearDrag).toHaveBeenCalledTimes(1);
  });

  it("omits drop-target attributes when draggable is true but droppable is false", () => {
    seed(null);
    const { dndProps } = draggableProps("feature", { droppable: false });
    expect("data-branch-drop-target" in dndProps).toBe(false);
  });
});
