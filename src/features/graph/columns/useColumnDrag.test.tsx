import { useRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GRAPH_COLUMN_WIDTH_LIMITS, GraphColumnId } from "@/store/ui";
import {
  COLUMN_CSS_VAR,
  MIN_SURFACE_WIDTH_CSS_VAR,
  useColumnDrag,
  type DraggableGraphColumnId,
} from "./useColumnDrag";

function Harness({
  columnId = GraphColumnId.Author,
  startWidth = 120,
  direction = 1,
  minSurfaceWidth = 500,
  onCommit,
}: {
  columnId?: DraggableGraphColumnId;
  startWidth?: number;
  direction?: 1 | -1;
  minSurfaceWidth?: number;
  onCommit: (width: number) => void;
}) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const { onPointerDown } = useColumnDrag({
    surfaceRef,
    columnId,
    startWidth,
    direction,
    minSurfaceWidth,
    onCommit,
  });

  return (
    <div ref={surfaceRef} data-testid="surface">
      <div role="separator" onPointerDown={onPointerDown} />
    </div>
  );
}

describe("useColumnDrag", () => {
  let rafQueue: Array<{ id: number; cb: FrameRequestCallback }>;
  let nextRafId: number;

  beforeEach(() => {
    rafQueue = [];
    nextRafId = 1;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      rafQueue = rafQueue.filter((entry) => entry.id !== id);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  });

  const flushRaf = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const entry of batch) {
      entry.cb(performance.now());
    }
  };

  it("previews via rAF-throttled CSS variables and commits once with clamped width on pointerup", () => {
    const onCommit = vi.fn();
    render(<Harness columnId={GraphColumnId.Author} startWidth={120} direction={1} onCommit={onCommit} />);

    const surface = screen.getByTestId("surface");
    const sep = screen.getByRole("separator");

    fireEvent.pointerDown(sep, { clientX: 200, button: 0, pointerId: 1 });
    expect(document.body.style.cursor).toBe("col-resize");
    expect(document.body.style.userSelect).toBe("none");

    // Multiple moves within a single frame schedule at most one rAF and never commit.
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 220 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 250 });
    expect(rafQueue).toHaveLength(1);
    expect(onCommit).not.toHaveBeenCalled();

    flushRaf();
    expect(surface.style.getPropertyValue(COLUMN_CSS_VAR.author)).toBe("170px");
    expect(surface.style.getPropertyValue(MIN_SURFACE_WIDTH_CSS_VAR)).toBe("550px");
    expect(onCommit).not.toHaveBeenCalled();

    // Drag beyond max clamps to GRAPH_COLUMN_WIDTH_LIMITS.author.max (260).
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 900 });
    flushRaf();
    expect(surface.style.getPropertyValue(COLUMN_CSS_VAR.author)).toBe(
      `${GRAPH_COLUMN_WIDTH_LIMITS.author.max}px`,
    );
    expect(onCommit).not.toHaveBeenCalled();

    // Pointer release clears preview vars, restores body styles, and commits once.
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 240 });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 900 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(GRAPH_COLUMN_WIDTH_LIMITS.author.max);
    expect(surface.style.getPropertyValue(COLUMN_CSS_VAR.author)).toBe("");
    expect(surface.style.getPropertyValue(MIN_SURFACE_WIDTH_CSS_VAR)).toBe("");
    expect(document.body.style.cursor).toBe("");
    expect(document.body.style.userSelect).toBe("");

    // Trailing moves after release are ignored.
    fireEvent.pointerMove(window, { clientX: 150 });
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("supports left-edge (-1 direction) handles", () => {
    const onCommit = vi.fn();
    render(<Harness columnId={GraphColumnId.Date} startWidth={128} direction={-1} onCommit={onCommit} />);

    const surface = screen.getByTestId("surface");
    fireEvent.pointerDown(screen.getByRole("separator"), { clientX: 500, button: 0 });
    fireEvent.pointerMove(window, { clientX: 460 });
    flushRaf();
    expect(surface.style.getPropertyValue(COLUMN_CSS_VAR.date)).toBe("168px");

    fireEvent.pointerUp(window, { clientX: 460 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(168);
  });

  it("cancels and reverts CSS preview on Escape without committing", () => {
    const onCommit = vi.fn();
    render(<Harness columnId={GraphColumnId.BranchTag} startWidth={140} direction={1} onCommit={onCommit} />);

    const surface = screen.getByTestId("surface");
    fireEvent.pointerDown(screen.getByRole("separator"), { clientX: 140, button: 0 });
    fireEvent.pointerMove(window, { clientX: 200 });
    flushRaf();
    expect(surface.style.getPropertyValue(COLUMN_CSS_VAR.branchTag)).toBe("200px");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(surface.style.getPropertyValue(COLUMN_CSS_VAR.branchTag)).toBe("");
    expect(surface.style.getPropertyValue(MIN_SURFACE_WIDTH_CSS_VAR)).toBe("");
    expect(document.body.style.cursor).toBe("");
    expect(document.body.style.userSelect).toBe("");

    fireEvent.pointerUp(window);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("cancels cleanly on pointercancel without committing", () => {
    const onCommit = vi.fn();
    render(<Harness columnId={GraphColumnId.Sha} startWidth={72} direction={-1} onCommit={onCommit} />);

    const surface = screen.getByTestId("surface");
    fireEvent.pointerDown(screen.getByRole("separator"), { clientX: 400, button: 0 });
    fireEvent.pointerMove(window, { clientX: 370 });
    flushRaf();
    expect(surface.style.getPropertyValue(COLUMN_CSS_VAR.sha)).toBe("102px");

    fireEvent.pointerCancel(window);
    expect(surface.style.getPropertyValue(COLUMN_CSS_VAR.sha)).toBe("");
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("ignores non-primary button presses and clicks without movement", () => {
    const onCommit = vi.fn();
    render(<Harness columnId={GraphColumnId.Author} startWidth={116} direction={1} onCommit={onCommit} />);

    fireEvent.pointerDown(screen.getByRole("separator"), { clientX: 200, button: 2 });
    expect(document.body.style.cursor).toBe("");

    fireEvent.pointerDown(screen.getByRole("separator"), { clientX: 200, button: 0 });
    fireEvent.pointerUp(window);
    expect(onCommit).not.toHaveBeenCalled();
  });
});
