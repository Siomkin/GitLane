import { describe, expect, it } from "vitest";
import { focusScrollKey, hunkRowIndices, stepHunkIndex } from "./hunkNavModel";

describe("stepHunkIndex", () => {
  it("starts at the first or last hunk when nothing is current", () => {
    expect(stepHunkIndex(3, null, 1)).toBe(0);
    expect(stepHunkIndex(3, null, -1)).toBe(2);
  });

  it("steps forward and backward with wrap-around", () => {
    expect(stepHunkIndex(3, 0, 1)).toBe(1);
    expect(stepHunkIndex(3, 2, 1)).toBe(0);
    expect(stepHunkIndex(3, 0, -1)).toBe(2);
    expect(stepHunkIndex(3, 1, -1)).toBe(0);
  });

  it("treats an out-of-range index as unset and ignores empty diffs", () => {
    expect(stepHunkIndex(3, 3, 1)).toBe(0);
    expect(stepHunkIndex(3, -1, -1)).toBe(2);
    expect(stepHunkIndex(0, null, 1)).toBeNull();
    expect(stepHunkIndex(0, 0, -1)).toBeNull();
  });
});

describe("hunkRowIndices", () => {
  it("returns the row positions of hunk headers in order", () => {
    const rows = [
      { kind: "file-header" },
      { kind: "hunk" },
      { kind: "line" },
      { kind: "hunk" },
      { kind: "file-header" },
      { kind: "hunk" },
    ];
    expect(hunkRowIndices(rows)).toEqual([1, 3, 5]);
    expect(hunkRowIndices([])).toEqual([]);
  });
});

describe("focusScrollKey", () => {
  it("encodes hunk, line and request id, and null without a focus", () => {
    expect(focusScrollKey(null)).toBeNull();
    expect(focusScrollKey(undefined)).toBeNull();
    expect(focusScrollKey({ hunkIndex: 1 })).toBe("1:h:0");
    expect(focusScrollKey({ hunkIndex: 1, lineIndex: 4 })).toBe("1:4:0");
    expect(focusScrollKey({ hunkIndex: 1, requestId: 3 })).toBe("1:h:3");
    expect(focusScrollKey({ hunkIndex: 1, lineIndex: 0, requestId: 2 })).toBe("1:0:2");
  });
});
