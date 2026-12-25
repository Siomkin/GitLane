import { describe, expect, it } from "vitest";
import {
  diffNavigationTargets,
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

describe("diffNavigationTargets", () => {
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
