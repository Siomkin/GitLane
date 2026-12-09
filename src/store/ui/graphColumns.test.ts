import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  GraphColumnId,
  GRAPH_COLUMN_WIDTH_LIMITS,
  sanitizeGraphColumnWidths,
  sanitizeGraphColumns,
  useUi,
} from "@/store/ui";

describe("graphColumns store slice", () => {
  beforeEach(() => {
    useUi.getState().resetGraphColumns();
  });

  it("starts with the default three-column preset", () => {
    expect(useUi.getState().graphColumns).toEqual(DEFAULT_GRAPH_COLUMNS);
    expect(useUi.getState().graphColumnWidths).toEqual(DEFAULT_GRAPH_COLUMN_WIDTHS);
  });

  it("toggles columns and guards against hiding the last visible column", () => {
    const { toggleGraphColumn } = useUi.getState();
    toggleGraphColumn(GraphColumnId.Graph);
    toggleGraphColumn(GraphColumnId.Date);
    expect(useUi.getState().graphColumns).toEqual({
      branchTag: false,
      graph: false,
      message: true,
      author: false,
      date: false,
      sha: false,
    });

    // Attempting to uncheck the sole remaining column is a no-op
    toggleGraphColumn(GraphColumnId.Message);
    expect(useUi.getState().graphColumns.message).toBe(true);
  });

  it("clamps resized column widths to per-column bounds", () => {
    const { setGraphColumnWidth } = useUi.getState();
    setGraphColumnWidth(GraphColumnId.BranchTag, 10);
    expect(useUi.getState().graphColumnWidths.branchTag).toBe(
      GRAPH_COLUMN_WIDTH_LIMITS.branchTag.min,
    );

    setGraphColumnWidth(GraphColumnId.Author, 999);
    expect(useUi.getState().graphColumnWidths.author).toBe(GRAPH_COLUMN_WIDTH_LIMITS.author.max);

    setGraphColumnWidth(GraphColumnId.Sha, Number.NaN);
    expect(useUi.getState().graphColumnWidths.sha).toBe(DEFAULT_GRAPH_COLUMN_WIDTHS.sha);
  });

  it("resets both visibility and widths to defaults", () => {
    useUi.getState().toggleGraphColumn(GraphColumnId.BranchTag);
    useUi.getState().toggleGraphColumn(GraphColumnId.Sha);
    useUi.getState().setGraphColumnWidth(GraphColumnId.BranchTag, 220);

    useUi.getState().resetGraphColumns();
    expect(useUi.getState().graphColumns).toEqual(DEFAULT_GRAPH_COLUMNS);
    expect(useUi.getState().graphColumnWidths).toEqual(DEFAULT_GRAPH_COLUMN_WIDTHS);
  });

  it("sanitizes corrupt or all-false persisted column values", () => {
    expect(sanitizeGraphColumns(null)).toEqual(DEFAULT_GRAPH_COLUMNS);
    expect(
      sanitizeGraphColumns({
        branchTag: false,
        graph: false,
        message: false,
        author: false,
        date: false,
        sha: false,
      }),
    ).toEqual(DEFAULT_GRAPH_COLUMNS);
    expect(sanitizeGraphColumns({ author: true, sha: "yes" })).toEqual({
      ...DEFAULT_GRAPH_COLUMNS,
      author: true,
    });

    expect(sanitizeGraphColumnWidths({ branchTag: 10, author: 500, date: "bad" })).toEqual({
      branchTag: GRAPH_COLUMN_WIDTH_LIMITS.branchTag.min,
      author: GRAPH_COLUMN_WIDTH_LIMITS.author.max,
      date: DEFAULT_GRAPH_COLUMN_WIDTHS.date,
      sha: DEFAULT_GRAPH_COLUMN_WIDTHS.sha,
    });
  });
});
