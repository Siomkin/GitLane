import { describe, expect, it } from "vitest";
import type { DiffHunk } from "@/lib/api";
import { flattenSplit, flattenUnified } from "@/features/review/diff-view/model/diffRows";
import {
  computeGaps,
  EXPAND_STEP,
  expandGap,
  gapActions,
  remainingGap,
  SHOW_ALL_THRESHOLD,
  sliceExpandedLines,
  spliceSplitContextRows,
  spliceUnifiedContextRows,
} from "./contextExpand";

const makeHunk = (oldStart: number, newStart: number, len = 3): DiffHunk => ({
  header: `@@ -${oldStart},${len} +${newStart},${len} @@`,
  lines: Array.from({ length: len }, (_, i) => ({
    kind: i === 1 ? ("add" as const) : ("ctx" as const),
    oldNo: i === 1 ? null : oldStart + i,
    newNo: newStart + i,
    content: `hunk line ${newStart + i}`,
  })),
});

describe("contextExpand", () => {
  it("computes top, between-hunk, and bottom gaps accurately", () => {
    const hunks = [makeHunk(15, 15, 3), makeHunk(80, 80, 3)];
    const gaps = computeGaps(hunks, 100);
    expect(gaps).toEqual([
      { id: "top", position: "top", beforeHunkIndex: 0, oldStart: 1, newStart: 1, count: 14 },
      { id: "between:1", position: "between", beforeHunkIndex: 1, oldStart: 18, newStart: 18, count: 62 },
      { id: "bottom", position: "bottom", beforeHunkIndex: null, oldStart: 83, newStart: 83, count: 18 },
    ]);
  });

  it("offers a single Show all action for gaps <= 40 lines and expands them in one step", () => {
    const [topGap] = computeGaps([makeHunk(SHOW_ALL_THRESHOLD + 1, SHOW_ALL_THRESHOLD + 1, 3)]);
    expect(topGap.count).toBe(40);
    expect(gapActions(topGap)).toEqual({ kind: "all", remaining: 40 });

    const expanded = expandGap(topGap, undefined, "all");
    expect(remainingGap(topGap, expanded).remaining).toBe(0);
    expect(gapActions(topGap, expanded)).toEqual({ kind: "none", remaining: 0 });
  });

  it("offers stepped 20-line actions for gaps > 40 lines and transitions cleanly on repeated expansions", () => {
    const hunks = [makeHunk(1, 1, 3), makeHunk(70, 70, 3)];
    const [between] = computeGaps(hunks);
    expect(between.count).toBe(66);
    expect(gapActions(between)).toEqual({
      kind: "stepped",
      remaining: 66,
      step: EXPAND_STEP,
      canDown: true,
      canUp: true,
    });

    const step1 = expandGap(between, undefined, "down");
    expect(remainingGap(between, step1)).toMatchObject({ fromTop: 20, fromBottom: 0, remaining: 46 });
    expect(gapActions(between, step1)).toMatchObject({ kind: "stepped", remaining: 46 });

    const step2 = expandGap(between, step1, "up");
    expect(remainingGap(between, step2)).toMatchObject({ fromTop: 20, fromBottom: 20, remaining: 26 });
    expect(gapActions(between, step2)).toEqual({ kind: "all", remaining: 26 });

    const step3 = expandGap(between, step2, "all");
    expect(remainingGap(between, step3).remaining).toBe(0);
  });

  it("restricts top gap to up-only and bottom gap to down-only when stepped", () => {
    const hunks = [makeHunk(60, 60, 3)];
    const [topGap, bottomGap] = computeGaps(hunks, 150);
    expect(gapActions(topGap)).toEqual({
      kind: "stepped",
      remaining: 59,
      step: 20,
      canDown: false,
      canUp: true,
    });
    expect(gapActions(bottomGap)).toEqual({
      kind: "stepped",
      remaining: 88,
      step: 20,
      canDown: true,
      canUp: false,
    });
  });

  it("slices exact old/new line numbers from fileLines and preserves staging indices when splicing", () => {
    const fileLines = Array.from({ length: 100 }, (_, i) => `file line ${i + 1}`);
    const hunks = [makeHunk(10, 10, 3), makeHunk(70, 70, 3)];
    const gaps = computeGaps(hunks, 100);
    const between = gaps.find((g) => g.id === "between:1")!;
    const exp = expandGap(between, undefined, "down");
    const { topLines, bottomLines } = sliceExpandedLines(between, exp, fileLines);

    expect(topLines).toHaveLength(20);
    expect(topLines[0]).toEqual({ kind: "ctx", oldNo: 13, newNo: 13, content: "file line 13" });
    expect(topLines[19]).toEqual({ kind: "ctx", oldNo: 32, newNo: 32, content: "file line 32" });
    expect(bottomLines).toHaveLength(0);

    const unified = flattenUnified(hunks);
    const splicedU = spliceUnifiedContextRows(unified, gaps, { "between:1": exp }, fileLines, null);
    const originalU = splicedU.filter((r) => r.kind === "header" || r.kind === "line");
    expect(originalU).toEqual(unified);

    const split = flattenSplit(hunks);
    const splicedS = spliceSplitContextRows(split, gaps, { "between:1": exp }, fileLines, null);
    const originalS = splicedS.filter((r) => r.kind === "header" || r.kind === "row");
    expect(originalS).toEqual(split);
  });
});
