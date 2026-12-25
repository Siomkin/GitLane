import { describe, expect, it } from "vitest";
import type { DiffLine } from "@/lib/api";
import type { SplitDisplayRow, UnifiedDisplayRow } from "@/features/review/context-expand/contextExpand";
import { findSplitFocusRow, findUnifiedFocusRow } from "./diffFocus";

const line = (content: string): DiffLine => ({
  kind: "add",
  oldNo: null,
  newNo: 1,
  content,
});

const unifiedRows: UnifiedDisplayRow[] = [
  { kind: "header", header: "@@ -1 +1 @@", hunkIndex: 0, add: 1, del: 0, key: "h0" },
  { kind: "line", line: line("a"), hunkIndex: 0, lineIndex: 0, seq: 0, key: "h0l0" },
  { kind: "header", header: "@@ -5 +5 @@", hunkIndex: 1, add: 1, del: 0, key: "h1" },
  { kind: "line", line: line("b"), hunkIndex: 1, lineIndex: 0, seq: 1, key: "h1l0" },
  { kind: "line", line: line("c"), hunkIndex: 1, lineIndex: 1, seq: 2, key: "h1l1" },
];

const splitRows: SplitDisplayRow[] = [
  { kind: "header", header: "@@ -1 +1 @@", hunkIndex: 0, add: 1, del: 0, key: "h0" },
  { kind: "row", row: { left: null, right: { line: line("a"), lineIndex: 0 } }, hunkIndex: 0, leftSeq: null, rightSeq: 0, key: "h0r0" },
  { kind: "header", header: "@@ -5 +5 @@", hunkIndex: 1, add: 1, del: 0, key: "h1" },
  { kind: "row", row: { left: { line: line("b"), lineIndex: 1 }, right: null }, hunkIndex: 1, leftSeq: 1, rightSeq: null, key: "h1r0" },
];

describe("findUnifiedFocusRow", () => {
  it("targets the hunk header for a hunk-start focus", () => {
    expect(findUnifiedFocusRow(unifiedRows, { hunkIndex: 0 })).toBe(0);
    expect(findUnifiedFocusRow(unifiedRows, { hunkIndex: 1 })).toBe(2);
  });

  it("falls back to the first row of the hunk when headers are hidden", () => {
    const withoutHeaders = unifiedRows.filter((row) => row.kind !== "header");
    expect(findUnifiedFocusRow(withoutHeaders, { hunkIndex: 1 })).toBe(1);
  });

  it("targets a specific line and reports missing targets as -1", () => {
    expect(findUnifiedFocusRow(unifiedRows, { hunkIndex: 1, lineIndex: 1 })).toBe(4);
    expect(findUnifiedFocusRow(unifiedRows, { hunkIndex: 2 })).toBe(-1);
    expect(findUnifiedFocusRow(unifiedRows, { hunkIndex: 1, lineIndex: 9 })).toBe(-1);
  });
});

describe("findSplitFocusRow", () => {
  it("targets the hunk header for a hunk-start focus", () => {
    expect(findSplitFocusRow(splitRows, { hunkIndex: 0 })).toBe(0);
    expect(findSplitFocusRow(splitRows, { hunkIndex: 1 })).toBe(2);
  });

  it("falls back to the first row of the hunk when headers are hidden", () => {
    const withoutHeaders = splitRows.filter((row) => row.kind !== "header");
    expect(findSplitFocusRow(withoutHeaders, { hunkIndex: 1 })).toBe(1);
  });

  it("matches either side's line index and reports missing targets as -1", () => {
    expect(findSplitFocusRow(splitRows, { hunkIndex: 0, lineIndex: 0 })).toBe(1);
    expect(findSplitFocusRow(splitRows, { hunkIndex: 1, lineIndex: 1 })).toBe(3);
    expect(findSplitFocusRow(splitRows, { hunkIndex: 2 })).toBe(-1);
    expect(findSplitFocusRow(splitRows, { hunkIndex: 1, lineIndex: 9 })).toBe(-1);
  });
});
