import { describe, expect, it } from "vitest";
import type { DiffHunk, DiffLine } from "@/lib/api";
import { diffNavigationTargets } from "@/features/review/diff-hunk-nav";
import {
  countsLabel,
  currentHeaderIndex,
  emptyDiffNotice,
  flattenSplit,
  flattenUnified,
  labelRuns,
  toSplitRows,
} from "./diffRows";

const line = (
  kind: DiffLine["kind"],
  content: string,
  oldNo: number | null,
  newNo: number | null,
): DiffLine => ({ kind, content, oldNo, newNo });

const hunk = (header: string, lines: DiffLine[]): DiffHunk => ({ header, lines });

describe("flattenUnified", () => {
  it("emits a header row then one row per line, in order, with unique keys", () => {
    const rows = flattenUnified([
      hunk("@@ -1,2 +1,2 @@", [
        line("ctx", "a", 1, 1),
        line("del", "b", 2, null),
        line("add", "B", null, 2),
      ]),
      hunk("@@ -10 +10 @@", [line("ctx", "c", 10, 10)]),
    ]);

    expect(rows.map((r) => r.kind)).toEqual([
      "header",
      "line",
      "line",
      "line",
      "header",
      "line",
    ]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    expect(rows[0]).toMatchObject({ kind: "header", header: "@@ -1,2 +1,2 @@", hunkIndex: 0 });
    expect(rows[2]).toMatchObject({ kind: "line", hunkIndex: 0, lineIndex: 1 });
    expect(rows[4]).toMatchObject({ kind: "header", header: "@@ -10 +10 @@", hunkIndex: 1 });
  });
});

describe("toSplitRows", () => {
  it("mirrors context and pairs deletions with additions", () => {
    const rows = toSplitRows([
      line("ctx", "x", 1, 1),
      line("del", "old", 2, null),
      line("add", "new", null, 2),
      line("del", "gone", 3, null),
      line("add", "a", null, 3),
      line("add", "b", null, 4),
    ]);

    expect(rows).toHaveLength(4);
    expect([rows[0].left?.line.content, rows[0].right?.line.content]).toEqual(["x", "x"]);
    expect([rows[1].left?.line.content, rows[1].right?.line.content]).toEqual(["old", "new"]);
    expect([rows[1].left?.lineIndex, rows[1].right?.lineIndex]).toEqual([1, 2]);
    expect([rows[2].left?.line.content, rows[2].right?.line.content]).toEqual(["gone", "a"]);
    // The extra addition has no deletion to pair with → blank left half.
    expect(rows[3].left).toBeNull();
    expect(rows[3].right?.line.content).toBe("b");
    expect(rows[3].right?.lineIndex).toBe(5);
  });
});

describe("flattenSplit", () => {
  it("emits a header row then one row per paired split row", () => {
    const rows = flattenSplit([
      hunk("@@ -1 +1 @@", [line("del", "old", 1, null), line("add", "new", null, 1)]),
    ]);

    expect(rows.map((r) => r.kind)).toEqual(["header", "row"]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    expect(rows[0]).toMatchObject({ kind: "header", hunkIndex: 0 });
    expect(rows[1]).toMatchObject({ kind: "row", hunkIndex: 0 });
  });
});

describe("labelRuns", () => {
  const whole = [
    hunk("@@ -1,6 +1,8 @@", [
      line("add", "top", null, 1),
      line("ctx", "a", 1, 2),
      line("del", "b", 2, null),
      line("add", "B", null, 3),
      line("add", "B2", null, 4),
      line("del", "c", 3, null),
      line("ctx", "d", 4, 5),
      line("del", "e", 5, null),
    ]),
  ];

  it.each([
    ["unified", labelRuns(flattenUnified(whole))],
    ["split", labelRuns(flattenSplit(whole))],
  ])("replaces the @@ header with one label per run (%s)", (_name, rows) => {
    const labels = rows.flatMap((r) => (r.kind === "run-header" ? [r] : []));
    expect(rows.some((r) => (r.kind as string) === "header")).toBe(false);
    expect(labels.map((r) => [r.runIndex, r.totalRuns, r.add, r.del])).toEqual([
      [0, 3, 1, 0],
      [1, 3, 2, 2],
      [2, 3, 0, 1],
    ]);
    expect(rows[0].kind).toBe("run-header");
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    // The header counter counts these targets, so the two must agree.
    expect(labels).toHaveLength(
      diffNavigationTargets({ binary: false, wholeFile: true, hunks: whole }).length,
    );
  });

  it("splits runs that touch across a hunk boundary", () => {
    const rows = labelRuns(
      flattenUnified([hunk("@@ a @@", [line("add", "x", null, 1)]), hunk("@@ b @@", [line("add", "y", null, 9)])]),
    );
    expect(rows.map((r) => r.kind)).toEqual(["run-header", "line", "run-header", "line"]);
  });
});

describe("currentHeaderIndex", () => {
  const rows = [{ kind: "fold" }, { kind: "header" }, { kind: "line" }, { kind: "line" }, { kind: "run-header" }];

  it("finds the header that owns the focused row", () => {
    expect(currentHeaderIndex(rows, 1)).toBe(1);
    expect(currentHeaderIndex(rows, 3)).toBe(1);
    expect(currentHeaderIndex(rows, 4)).toBe(4);
  });

  it("is null without a focus or a header above it", () => {
    expect(currentHeaderIndex(rows, null)).toBeNull();
    expect(currentHeaderIndex(rows, -1)).toBeNull();
    expect(currentHeaderIndex(rows, 0)).toBeNull();
  });
});

describe("countsLabel", () => {
  it("leaves out a side with no lines", () => {
    expect([countsLabel(4, 3), countsLabel(2, 0), countsLabel(0, 1)]).toEqual(["+4 −3", "+2", "−1"]);
  });
});

describe("emptyDiffNotice", () => {
  it("explains a hunkless rename as a move that left the content alone", () => {
    expect(emptyDiffNotice("R")).toMatch(/^Renamed/);
  });

  it("falls back to a plain no-content-changes line for every other status", () => {
    for (const status of ["M", "A", "D", "U", "C", "T", "X"] as const) {
      expect(emptyDiffNotice(status)).toBe("No content changes");
    }
  });

  it("explains hidden whitespace changes only when whitespaceOnly is confirmed by the diff", () => {
    expect(emptyDiffNotice("M", true)).toBe(
      "Only whitespace changes — hidden by current filter",
    );
    expect(emptyDiffNotice("M", false)).toBe("No content changes");
    expect(emptyDiffNotice("R", false)).toMatch(/^Renamed/);
  });
});
