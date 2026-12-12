import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  DEFAULT_GRAPH_DATE_SHOW_TIME,
  GraphColumnId,
  GRAPH_COLUMN_WIDTH_LIMITS,
  isDefaultGraphColumnPrefs,
  persistedUiState,
  sanitizeGraphColumnWidths,
  sanitizeGraphColumns,
  sanitizeGraphDateShowTime,
  sanitizeGraphDateWidthCustomized,
  useUi,
} from "@/store/ui";

describe("graphColumns store slice", () => {
  beforeEach(() => {
    useUi.getState().resetGraphColumns();
  });

  it("starts with the default three-column preset", () => {
    expect(useUi.getState().graphColumns).toEqual(DEFAULT_GRAPH_COLUMNS);
    expect(useUi.getState().graphColumnWidths).toEqual(DEFAULT_GRAPH_COLUMN_WIDTHS);
    expect(useUi.getState().graphDateShowTime).toBe(DEFAULT_GRAPH_DATE_SHOW_TIME);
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

    setGraphColumnWidth(GraphColumnId.Date, 200);
    expect(useUi.getState().graphColumnWidths.date).toBe(200);

    setGraphColumnWidth(GraphColumnId.Date, 500);
    expect(useUi.getState().graphColumnWidths.date).toBe(220);
    expect(GRAPH_COLUMN_WIDTH_LIMITS.date.max).toBe(220);

    setGraphColumnWidth(GraphColumnId.Sha, Number.NaN);
    expect(useUi.getState().graphColumnWidths.sha).toBe(DEFAULT_GRAPH_COLUMN_WIDTHS.sha);
  });

  it("toggles, persists, sanitizes, and resets graphDateShowTime", () => {
    expect(useUi.getState().graphDateShowTime).toBe(false);
    expect(
      isDefaultGraphColumnPrefs(
        useUi.getState().graphColumns,
        useUi.getState().graphColumnWidths,
        useUi.getState().graphDateShowTime,
      ),
    ).toBe(true);

    useUi.getState().toggleGraphDateShowTime();
    expect(useUi.getState().graphDateShowTime).toBe(true);
    expect(persistedUiState(useUi.getState()).graphDateShowTime).toBe(true);
    expect(
      isDefaultGraphColumnPrefs(
        useUi.getState().graphColumns,
        useUi.getState().graphColumnWidths,
        useUi.getState().graphDateShowTime,
      ),
    ).toBe(false);

    expect(sanitizeGraphDateShowTime(true)).toBe(true);
    expect(sanitizeGraphDateShowTime(false)).toBe(false);
    expect(sanitizeGraphDateShowTime("yes")).toBe(false);
    expect(sanitizeGraphDateShowTime(null)).toBe(false);
    expect(sanitizeGraphDateShowTime(1)).toBe(false);

    useUi.getState().resetGraphColumns();
    expect(useUi.getState().graphDateShowTime).toBe(false);
  });

  it("resets visibility, widths, and show-time to defaults", () => {
    useUi.getState().toggleGraphColumn(GraphColumnId.BranchTag);
    useUi.getState().toggleGraphColumn(GraphColumnId.Sha);
    useUi.getState().toggleGraphDateShowTime();
    useUi.getState().setGraphColumnWidth(GraphColumnId.BranchTag, 220);

    useUi.getState().resetGraphColumns();
    expect(useUi.getState().graphColumns).toEqual(DEFAULT_GRAPH_COLUMNS);
    expect(useUi.getState().graphColumnWidths).toEqual(DEFAULT_GRAPH_COLUMN_WIDTHS);
    expect(useUi.getState().graphDateShowTime).toBe(false);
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

  it("tracks explicit Date width customization even when resized to the default 128px", () => {
    expect(useUi.getState().graphDateWidthCustomized).toBe(false);

    useUi.getState().setGraphColumnWidth(GraphColumnId.Date, DEFAULT_GRAPH_COLUMN_WIDTHS.date);
    expect(useUi.getState().graphColumnWidths.date).toBe(DEFAULT_GRAPH_COLUMN_WIDTHS.date);
    expect(useUi.getState().graphDateWidthCustomized).toBe(true);
    expect(persistedUiState(useUi.getState()).graphDateWidthCustomized).toBe(true);

    expect(sanitizeGraphDateWidthCustomized(true, DEFAULT_GRAPH_COLUMN_WIDTHS)).toBe(true);
    expect(sanitizeGraphDateWidthCustomized(false, { ...DEFAULT_GRAPH_COLUMN_WIDTHS, date: 180 })).toBe(
      false,
    );
    expect(sanitizeGraphDateWidthCustomized(undefined, DEFAULT_GRAPH_COLUMN_WIDTHS)).toBe(false);
    expect(
      sanitizeGraphDateWidthCustomized(undefined, { ...DEFAULT_GRAPH_COLUMN_WIDTHS, date: 180 }),
    ).toBe(true);

    useUi.getState().resetGraphColumns();
    expect(useUi.getState().graphDateWidthCustomized).toBe(false);
  });
});
