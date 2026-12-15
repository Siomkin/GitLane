import { describe, expect, it } from "vitest";
import { computeGraphCanvasWindow } from "./graphCanvasWindow";

describe("computeGraphCanvasWindow", () => {
  const rowHeight = 34;
  const overscanRows = 24;
  const scrollViewportHeight = 10 * rowHeight; // 10 visible rows
  const totalRows = 10_000;
  const surfaceHeight = totalRows * rowHeight;
  const expectedStableHeight = (10 + 1 + 2 * overscanRows) * rowHeight;

  it("keeps a constant canvas height from top overscan ramp through middle to bottom clamp", () => {
    // Top of history: 10 visible + 24 trailing overscan = 34 mounted rows
    const topWin = computeGraphCanvasWindow({
      firstItemStart: 0,
      lastItemEnd: 34 * rowHeight,
      scrollMargin: 0,
      scrollViewportHeight,
      surfaceHeight,
      rowHeight,
      overscanRows,
    });

    // Mid-scroll (partial row aligned): 24 leading + 11 visible + 24 trailing = 59 mounted rows
    const midWin = computeGraphCanvasWindow({
      firstItemStart: 5000 * rowHeight,
      lastItemEnd: 5059 * rowHeight,
      scrollMargin: 0,
      scrollViewportHeight,
      surfaceHeight,
      rowHeight,
      overscanRows,
    });

    // Bottom of history: 24 leading + 10 visible = 34 mounted rows
    const bottomWin = computeGraphCanvasWindow({
      firstItemStart: (totalRows - 34) * rowHeight,
      lastItemEnd: totalRows * rowHeight,
      scrollMargin: 0,
      scrollViewportHeight,
      surfaceHeight,
      rowHeight,
      overscanRows,
    });

    expect(topWin.height).toBe(expectedStableHeight);
    expect(midWin.height).toBe(expectedStableHeight);
    expect(bottomWin.height).toBe(expectedStableHeight);

    expect(topWin.top).toBe(0);
    expect(midWin.top).toBe(5000 * rowHeight);
    expect(bottomWin.top).toBe(surfaceHeight - expectedStableHeight);

    // Every mounted window is fully covered and clamped within [0, surfaceHeight].
    expect(topWin.top + topWin.height).toBeGreaterThanOrEqual(34 * rowHeight);
    expect(midWin.top + midWin.height).toBeGreaterThanOrEqual(5059 * rowHeight);
    expect(bottomWin.top).toBeLessThanOrEqual((totalRows - 34) * rowHeight);
    expect(bottomWin.top + bottomWin.height).toBe(surfaceHeight);
  });

  it("clamps short histories to surfaceHeight starting at offset 0", () => {
    const shortSurface = 5 * rowHeight;
    const win = computeGraphCanvasWindow({
      firstItemStart: 0,
      lastItemEnd: shortSurface,
      scrollMargin: 0,
      scrollViewportHeight,
      surfaceHeight: shortSurface,
      rowHeight,
      overscanRows,
    });

    expect(win).toEqual({ top: 0, height: shortSurface });
  });

  it("accounts for sticky-header scrollMargin without drifting top or height", () => {
    const scrollMargin = 28;
    const topWin = computeGraphCanvasWindow({
      firstItemStart: scrollMargin,
      lastItemEnd: scrollMargin + 34 * rowHeight,
      scrollMargin,
      scrollViewportHeight,
      surfaceHeight,
      rowHeight,
      overscanRows,
    });
    const midWin = computeGraphCanvasWindow({
      firstItemStart: scrollMargin + 200 * rowHeight,
      lastItemEnd: scrollMargin + 258 * rowHeight,
      scrollMargin,
      scrollViewportHeight,
      surfaceHeight,
      rowHeight,
      overscanRows,
    });

    expect(topWin).toEqual({ top: 0, height: expectedStableHeight });
    expect(midWin).toEqual({ top: 200 * rowHeight, height: expectedStableHeight });
  });

  it("updates canvas height when row density or viewport height changes", () => {
    const tallerViewport = computeGraphCanvasWindow({
      firstItemStart: 0,
      lastItemEnd: 44 * rowHeight,
      scrollMargin: 0,
      scrollViewportHeight: 20 * rowHeight,
      surfaceHeight,
      rowHeight,
      overscanRows,
    });
    expect(tallerViewport.height).toBe((20 + 1 + 2 * overscanRows) * rowHeight);

    const comfortableRowHeight = 40;
    const comfortableWin = computeGraphCanvasWindow({
      firstItemStart: 0,
      lastItemEnd: 34 * comfortableRowHeight,
      scrollMargin: 0,
      scrollViewportHeight: 10 * comfortableRowHeight,
      surfaceHeight: totalRows * comfortableRowHeight,
      rowHeight: comfortableRowHeight,
      overscanRows,
    });
    expect(comfortableWin.height).toBe((10 + 1 + 2 * overscanRows) * comfortableRowHeight);
  });
});
