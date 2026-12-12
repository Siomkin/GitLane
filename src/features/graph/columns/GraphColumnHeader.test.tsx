import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  GraphColumnId,
  MenuKind,
  useUi,
} from "@/store/ui";
import { computeColumnLayout } from "./columnLayout";
import { GraphColumnHeader } from "./GraphColumnHeader";

beforeEach(() => {
  useUi.setState({ menu: null });
});

describe("GraphColumnHeader", () => {
  it("renders nothing in the default 3-column layout", () => {
    const layout = computeColumnLayout(DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS, 100);
    const { container } = render(
      <GraphColumnHeader layout={layout} onResizeGraph={vi.fn()} onResizeColumn={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders headers for visible customized columns and opens context menu on right-click", () => {
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, branchTag: true, author: true, sha: true, date: false },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      100,
    );
    render(
      <GraphColumnHeader layout={layout} onResizeGraph={vi.fn()} onResizeColumn={vi.fn()} />,
    );

    expect(screen.getByRole("columnheader", { name: "Branch / Tag" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Graph" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Commit message" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Author" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "SHA" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Date" })).not.toBeInTheDocument();

    fireEvent.contextMenu(screen.getByTestId("graph-column-header"), {
      clientX: 200,
      clientY: 60,
    });
    expect(useUi.getState().menu).toEqual({
      kind: MenuKind.GraphColumns,
      state: { x: 200, y: 60 },
    });
  });

  it("invokes resize callbacks via keyboard arrows on column separators", () => {
    const onResizeGraph = vi.fn();
    const onResizeColumn = vi.fn();
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, branchTag: true, author: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      100,
    );
    render(
      <GraphColumnHeader
        layout={layout}
        onResizeGraph={onResizeGraph}
        onResizeColumn={onResizeColumn}
      />,
    );

    fireEvent.keyDown(screen.getByRole("separator", { name: "Resize Branch / Tag column" }), {
      key: "ArrowRight",
    });
    expect(onResizeColumn).toHaveBeenCalledWith(
      GraphColumnId.BranchTag,
      DEFAULT_GRAPH_COLUMN_WIDTHS.branchTag + 12,
    );

    fireEvent.keyDown(screen.getByRole("separator", { name: "Resize Graph column" }), {
      key: "ArrowRight",
    });
    expect(onResizeGraph).toHaveBeenCalledWith(112);
  });

  it("uses right-edge resize handles for Author, Date, and SHA when Commit message is hidden", () => {
    const onResizeColumn = vi.fn();
    const layout = computeColumnLayout(
      { branchTag: false, graph: false, message: false, author: true, date: true, sha: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      100,
    );
    render(
      <GraphColumnHeader
        layout={layout}
        onResizeGraph={vi.fn()}
        onResizeColumn={onResizeColumn}
      />,
    );

    const authorSep = screen.getByRole("separator", { name: "Resize Author column" });
    const dateSep = screen.getByRole("separator", { name: "Resize Date / Time column" });
    const shaSep = screen.getByRole("separator", { name: "Resize SHA column" });

    expect(authorSep.className).toContain("-right-1");
    expect(dateSep.className).toContain("-right-1");
    expect(shaSep.className).toContain("-right-1");

    // Dragging / nudging right grows each fixed-width column when Commit message is hidden
    fireEvent.keyDown(dateSep, { key: "ArrowRight" });
    expect(onResizeColumn).toHaveBeenCalledWith(
      GraphColumnId.Date,
      DEFAULT_GRAPH_COLUMN_WIDTHS.date + 12,
    );
    fireEvent.keyDown(shaSep, { key: "ArrowRight" });
    expect(onResizeColumn).toHaveBeenCalledWith(
      GraphColumnId.Sha,
      DEFAULT_GRAPH_COLUMN_WIDTHS.sha + 12,
    );
  });

  it("supports Shift+ArrowLeft/ArrowRight keyboard steps on left-edge and right-edge handles", () => {
    const onResizeColumn = vi.fn();
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, branchTag: true, author: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      100,
    );
    render(
      <GraphColumnHeader
        layout={layout}
        onResizeGraph={vi.fn()}
        onResizeColumn={onResizeColumn}
      />,
    );

    const branchSep = screen.getByRole("separator", { name: "Resize Branch / Tag column" });
    fireEvent.keyDown(branchSep, { key: "ArrowLeft", shiftKey: true });
    expect(onResizeColumn).toHaveBeenCalledWith(
      GraphColumnId.BranchTag,
      DEFAULT_GRAPH_COLUMN_WIDTHS.branchTag - 32,
    );

    // Author sits on the right of Commit message, so its handle is on the left edge (-1 direction)
    const authorSep = screen.getByRole("separator", { name: "Resize Author column" });
    expect(authorSep.className).toContain("-left-1");
    fireEvent.keyDown(authorSep, { key: "ArrowLeft", shiftKey: true });
    expect(onResizeColumn).toHaveBeenCalledWith(
      GraphColumnId.Author,
      DEFAULT_GRAPH_COLUMN_WIDTHS.author + 32,
    );
  });

  it("commits each drag once on release and cleans up listeners and body styles", () => {
    const onResizeColumn = vi.fn();
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, branchTag: true, author: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      100,
    );
    render(
      <GraphColumnHeader
        layout={layout}
        onResizeGraph={vi.fn()}
        onResizeColumn={onResizeColumn}
      />,
    );

    // Right-edge drag on Branch / Tag (+dx grows width)
    const branchSep = screen.getByRole("separator", { name: "Resize Branch / Tag column" });
    fireEvent.pointerDown(branchSep, { clientX: 140 });
    expect(document.body.style.cursor).toBe("col-resize");
    expect(document.body.style.userSelect).toBe("none");

    fireEvent.pointerMove(window, { clientX: 165 });
    expect(onResizeColumn).not.toHaveBeenCalled();
    fireEvent.pointerUp(window, { clientX: 165 });
    expect(onResizeColumn).toHaveBeenCalledTimes(1);
    expect(onResizeColumn).toHaveBeenCalledWith(
      GraphColumnId.BranchTag,
      DEFAULT_GRAPH_COLUMN_WIDTHS.branchTag + 25,
    );

    expect(document.body.style.cursor).toBe("");
    expect(document.body.style.userSelect).toBe("");

    onResizeColumn.mockClear();
    fireEvent.pointerMove(window, { clientX: 200 });
    expect(onResizeColumn).not.toHaveBeenCalled();

    // Left-edge drag on Author (-dx grows width when Commit message is visible)
    const authorSep = screen.getByRole("separator", { name: "Resize Author column" });
    fireEvent.pointerDown(authorSep, { clientX: 500 });
    fireEvent.pointerMove(window, { clientX: 480 });
    expect(onResizeColumn).not.toHaveBeenCalled();
    fireEvent.pointerUp(window, { clientX: 480 });
    expect(onResizeColumn).toHaveBeenCalledTimes(1);
    expect(onResizeColumn).toHaveBeenCalledWith(
      GraphColumnId.Author,
      DEFAULT_GRAPH_COLUMN_WIDTHS.author + 20,
    );
  });
});
