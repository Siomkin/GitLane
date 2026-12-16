import { useRef, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BranchKind } from "@/lib/api";
import { beginBranchPointerDrag } from "@/hooks/branchPointerDrag";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { SPRING_LOAD_OPEN_MS, useOverflowDrag } from "./useOverflowDrag";

function DragHarness() {
  const [open, setOpen] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const drag = useOverflowDrag({ open, popupRef, anchorRef, onOpenChange: setOpen });

  return (
    <div ref={anchorRef}>
      <span
        data-testid="drag-source"
        onPointerDown={(event) =>
          beginBranchPointerDrag({
            source: { name: "feature", kind: BranchKind.Local },
            event,
          })
        }
      >
        feature
      </span>
      <button
        type="button"
        data-testid="trigger"
        onPointerEnter={drag.onTriggerPointerEnter}
        onPointerLeave={drag.onTriggerPointerLeave}
      >
        +3
      </button>
      {open && (
        <div
          ref={popupRef}
          data-testid="popup"
          onPointerEnter={drag.onContentPointerEnter}
          onPointerLeave={drag.onContentPointerLeave}
        >
          open
        </div>
      )}
    </div>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  useRepo.setState({
    summary: {
      path: "/work/repo",
      workdir: "/work/repo",
      headBranch: "main",
      headOid: null,
      detached: false,
      unborn: false,
      isWorktree: false,
    },
  });
  useUi.setState({ menu: null, draggingFrom: null });
});

afterEach(() => {
  fireEvent.pointerCancel(window);
  vi.useRealTimers();
});

describe("useOverflowDrag", () => {
  it("spring-loads when pointerenter on +N precedes the pointermove that crosses the drag threshold", () => {
    render(<DragHarness />);
    const source = screen.getByTestId("drag-source");
    const trigger = screen.getByTestId("trigger");

    // Pointer starts on an adjacent pill, enters +N BEFORE threshold activation,
    // then crosses the 6px drag threshold and stays stationary on +N.
    fireEvent.pointerDown(source, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerEnter(trigger);
    expect(useUi.getState().draggingFrom).toBeNull();

    fireEvent.pointerMove(window, { clientX: 25, clientY: 10 });
    expect(useUi.getState().draggingFrom).toEqual({ name: "feature", kind: BranchKind.Local });
    expect(screen.queryByTestId("popup")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(SPRING_LOAD_OPEN_MS);
    });
    expect(screen.getByTestId("popup")).toBeInTheDocument();

    // Ending the drag closes the spring-loaded popover.
    fireEvent.pointerUp(window, { clientX: 25, clientY: 10 });
    expect(screen.queryByTestId("popup")).not.toBeInTheDocument();
  });

  it("cancels reconciled spring-load if pointer leaves +N before the dwell timer fires", () => {
    render(<DragHarness />);
    const source = screen.getByTestId("drag-source");
    const trigger = screen.getByTestId("trigger");

    fireEvent.pointerDown(source, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerEnter(trigger);
    fireEvent.pointerMove(window, { clientX: 25, clientY: 10 });
    fireEvent.pointerLeave(trigger);

    act(() => {
      vi.advanceTimersByTime(SPRING_LOAD_OPEN_MS);
    });
    expect(screen.queryByTestId("popup")).not.toBeInTheDocument();
  });

  it("does not spring-load if pointer entered and left +N before drag activation", () => {
    render(<DragHarness />);
    const source = screen.getByTestId("drag-source");
    const trigger = screen.getByTestId("trigger");

    fireEvent.pointerDown(source, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerEnter(trigger);
    fireEvent.pointerLeave(trigger);
    fireEvent.pointerMove(window, { clientX: 25, clientY: 10 });

    act(() => {
      vi.advanceTimersByTime(SPRING_LOAD_OPEN_MS);
    });
    expect(screen.queryByTestId("popup")).not.toBeInTheDocument();
  });
});
