import { describe, expect, it } from "vitest";
import {
  DEFAULT_DATE_WITH_TIME_WIDTH,
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  GraphColumnId,
  MIN_MESSAGE_COL_WIDTH,
  canToggleGraphColumn,
  computeColumnLayout,
  computeMessageColumnWidth,
  isDefaultGraphColumns,
} from "./columnLayout";

describe("columnLayout", () => {
  it("reports default 3-column layout as non-custom with zero branchOffset", () => {
    const layout = computeColumnLayout(DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS, 120);
    expect(layout.isCustom).toBe(false);
    expect(layout.branchOffset).toBe(0);
    expect(layout.graphColW).toBe(120);
    expect(layout.minSurfaceWidth).toBe(120 + 240 + DEFAULT_GRAPH_COLUMN_WIDTHS.date);
  });

  it("sets branchOffset and marks layout custom when Branch / Tag is enabled", () => {
    const visibility = { ...DEFAULT_GRAPH_COLUMNS, branchTag: true };
    const layout = computeColumnLayout(visibility, DEFAULT_GRAPH_COLUMN_WIDTHS, 120);
    expect(layout.isCustom).toBe(true);
    expect(layout.branchOffset).toBe(DEFAULT_GRAPH_COLUMN_WIDTHS.branchTag);
    expect(layout.graphColW).toBe(120);
  });

  it("zeroes graphColW when Graph is hidden", () => {
    const visibility = { ...DEFAULT_GRAPH_COLUMNS, graph: false, author: true, sha: true };
    const layout = computeColumnLayout(visibility, DEFAULT_GRAPH_COLUMN_WIDTHS, 120);
    expect(layout.isCustom).toBe(true);
    expect(layout.graphColW).toBe(0);
    expect(layout.minSurfaceWidth).toBe(
      240 +
        DEFAULT_GRAPH_COLUMN_WIDTHS.author +
        DEFAULT_GRAPH_COLUMN_WIDTHS.date +
        DEFAULT_GRAPH_COLUMN_WIDTHS.sha,
    );
  });

  it("detects default vs customized visibility", () => {
    expect(isDefaultGraphColumns(DEFAULT_GRAPH_COLUMNS)).toBe(true);
    expect(isDefaultGraphColumns({ ...DEFAULT_GRAPH_COLUMNS, date: false })).toBe(false);
    expect(isDefaultGraphColumns({ ...DEFAULT_GRAPH_COLUMNS, sha: true })).toBe(false);
  });

  it("prevents unchecking the sole remaining visible column", () => {
    const onlyMessage = {
      branchTag: false,
      graph: false,
      message: true,
      author: false,
      date: false,
      sha: false,
    };
    expect(canToggleGraphColumn(onlyMessage, GraphColumnId.Message)).toBe(false);
    expect(canToggleGraphColumn(onlyMessage, GraphColumnId.Author)).toBe(true);
  });

  it("widens the effective default Date width when dateShowTime is enabled and uncustomized", () => {
    const layout = computeColumnLayout(
      DEFAULT_GRAPH_COLUMNS,
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      120,
      true,
    );
    expect(layout.widths.date).toBe(DEFAULT_DATE_WITH_TIME_WIDTH);
    expect(layout.minSurfaceWidth).toBe(120 + 240 + DEFAULT_DATE_WITH_TIME_WIDTH);
    expect(layout.isCustom).toBe(false);
  });

  it("preserves a user-customized Date width when dateShowTime is enabled", () => {
    const customWidths = { ...DEFAULT_GRAPH_COLUMN_WIDTHS, date: 190 };
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, author: true },
      customWidths,
      120,
      true,
    );
    expect(layout.widths.date).toBe(190);
    expect(layout.minSurfaceWidth).toBe(120 + 240 + customWidths.author + 190);
  });

  it("keeps an explicit 128px Date width instead of snapping back to 220px when dateShowTime is enabled", () => {
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, author: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      120,
      true,
      true,
    );
    expect(layout.widths.date).toBe(DEFAULT_GRAPH_COLUMN_WIDTHS.date);
    expect(layout.minSurfaceWidth).toBe(
      120 + 240 + DEFAULT_GRAPH_COLUMN_WIDTHS.author + DEFAULT_GRAPH_COLUMN_WIDTHS.date,
    );
  });

  it("computes live Commit message column width and guards hidden or unmeasured viewports", () => {
    const layout = computeColumnLayout(DEFAULT_GRAPH_COLUMNS, DEFAULT_GRAPH_COLUMN_WIDTHS, 120);
    // Unmeasured viewport returns undefined so callers fall back to default cap.
    expect(computeMessageColumnWidth(layout, 0)).toBeUndefined();
    expect(computeMessageColumnWidth(layout, -10)).toBeUndefined();
    // Narrow viewport floors at MIN_MESSAGE_COL_WIDTH (240px).
    expect(computeMessageColumnWidth(layout, 400)).toBe(MIN_MESSAGE_COL_WIDTH);
    // Wide viewport expands message column beyond minimum: 800 - (120 + 128) = 552.
    expect(computeMessageColumnWidth(layout, 800)).toBe(800 - 120 - DEFAULT_GRAPH_COLUMN_WIDTHS.date);
    // Hidden message column returns undefined.
    const hiddenMessage = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, message: false },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      120,
    );
    expect(computeMessageColumnWidth(hiddenMessage, 800)).toBeUndefined();
  });
});
