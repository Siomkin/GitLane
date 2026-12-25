import { describe, expect, it } from "vitest";
import {
  diffNavigationTargets,
  focusScrollKey,
  hunkRowIndices,
  resolveFocusTarget,
  stepHunkIndex,
} from "./hunkNavModel";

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
  it("is the request id when present, else the hunk and line, and null without a focus", () => {
    expect(focusScrollKey(null)).toBeNull();
    expect(focusScrollKey(undefined)).toBeNull();
    expect(focusScrollKey({ hunkIndex: 1 })).toBe("1:h");
    expect(focusScrollKey({ hunkIndex: 1, lineIndex: 4 })).toBe("1:4");
    expect(focusScrollKey({ hunkIndex: 1, requestId: 3 })).toBe("3");
  });

  it("ignores a line shift within the same request", () => {
    expect(focusScrollKey({ hunkIndex: 0, lineIndex: 180, requestId: 1 })).toBe(
      focusScrollKey({ hunkIndex: 0, lineIndex: 182, requestId: 1 }),
    );
  });
});

describe("diffNavigationTargets", () => {
  it("maps each hunk in normal mode and skips binary or empty diffs", () => {
    expect(diffNavigationTargets(null)).toEqual([]);
    expect(diffNavigationTargets({ binary: true, hunks: [{ header: "", lines: [] }] })).toEqual([]);
    expect(diffNavigationTargets({ binary: false, hunks: [] })).toEqual([]);
    expect(
      diffNavigationTargets({
        binary: false,
        hunks: [
          { header: "@@ -1 +1 @@", lines: [] },
          { header: "@@ -10 +10 @@", lines: [] },
        ],
      }),
    ).toEqual([{ hunkIndex: 0 }, { hunkIndex: 1 }]);
  });

  it("extracts contiguous changed-line runs in whole-file mode", () => {
    const targets = diffNavigationTargets({
      binary: false,
      wholeFile: true,
      hunks: [
        {
          header: "@@ -1,7 +1,7 @@",
          lines: [
            { kind: "ctx", oldNo: 1, newNo: 1, content: "a" },
            { kind: "del", oldNo: 2, newNo: null, content: "old" },
            { kind: "add", oldNo: null, newNo: 2, content: "new" },
            { kind: "ctx", oldNo: 3, newNo: 3, content: "b" },
            { kind: "ctx", oldNo: 4, newNo: 4, content: "c" },
            { kind: "add", oldNo: null, newNo: 5, content: "added" },
            { kind: "ctx", oldNo: 5, newNo: 6, content: "d" },
          ],
        },
      ],
    });
    expect(targets).toEqual([
      { hunkIndex: 0, lineIndex: 1 },
      { hunkIndex: 0, lineIndex: 5 },
    ]);
  });
});

describe("resolveFocusTarget", () => {
  it("attaches requestId to the selected target and returns null when out of bounds", () => {
    const targets = [{ hunkIndex: 0, lineIndex: 2 }, { hunkIndex: 0, lineIndex: 9 }];
    expect(resolveFocusTarget(targets, null, 1)).toBeNull();
    expect(resolveFocusTarget(targets, 5, 1)).toBeNull();
    expect(resolveFocusTarget(targets, 1, 3)).toEqual({ hunkIndex: 0, lineIndex: 9, requestId: 3 });
    expect(resolveFocusTarget(targets, 0, undefined)).toEqual({ hunkIndex: 0, lineIndex: 2 });
  });
});
