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
});
