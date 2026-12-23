import { describe, expect, it } from "vitest";
import {
  buildLineEditor,
  buildResolved,
  parseConflict,
  pickSelection,
  toggledLine,
  unpickedLines,
  wholeSideOf,
  withBlock,
  type ConflictRegion,
  type HunkChoice,
} from "@/features/conflicts/conflictModel";

const TEXT = ["ctx", "<<<<<<< HEAD", "a1", "a2", "=======", "b1", ">>>>>>> x", "end", ""].join("\n");
const regions = parseConflict(TEXT);
const region = regions[1] as ConflictRegion;
const whole = (decision: "ours" | "theirs" | "both"): HunkChoice => ({ kind: "whole", decision, print: "p" });
const lines = (...keys: string[]): HunkChoice => ({ kind: "lines", selection: new Set(keys), print: "p" });
const none = () => new Set<string>();

describe("line picks", () => {
  it("shows a whole side as all of its lines ticked", () => {
    expect([...pickSelection(region, whole("ours"))]).toEqual(["a:0", "a:1"]);
    expect([...pickSelection(region, whole("theirs"))]).toEqual(["b:0"]);
    expect(pickSelection(region, whole("both")).size).toBe(3);
    expect(pickSelection(region, undefined).size).toBe(0);
  });

  it("names a selection after the whole side it amounts to", () => {
    expect(wholeSideOf(region, withBlock(none(), region, "a", true))).toBe("ours");
    expect(wholeSideOf(region, new Set(["b:0"]))).toBe("theirs");
    expect(wholeSideOf(region, new Set(["a:0", "a:1", "b:0"]))).toBe("both");
    expect(wholeSideOf(region, new Set(["a:0", "b:0"]))).toBeNull();
    expect(wholeSideOf(region, none())).toBeNull();
  });

  it("toggles one line without touching the selection it started from", () => {
    const start = new Set(["a:0"]);
    expect([...toggledLine(start, "a", 0)]).toEqual([]);
    expect([...toggledLine(start, "b", 0)]).toEqual(["a:0", "b:0"]);
    expect([...withBlock(start, region, "a", false)]).toEqual([]);
    expect([...start]).toEqual(["a:0"]);
  });

  it("keeps each picked line's own ending in the staged text", () => {
    const mixed = parseConflict(TEXT.replace("a2\n", "a2\r\n"));
    expect(buildResolved(mixed, { 1: lines("a:1", "b:0") })).toBe("ctx\na2\r\nb1\nend\n");
  });

  it("knows a side without lines was taken, not left open", () => {
    const deleted = parseConflict(TEXT.replace("a1\na2\n", ""))[1] as ConflictRegion;
    expect(unpickedLines(deleted, whole("ours"))).toEqual([]);
    expect(unpickedLines(region, whole("ours"))).toBeUndefined();
    expect(unpickedLines(region, undefined)).toBeUndefined();
  });
});

describe("buildLineEditor", () => {
  it("emits both panes and a placeholder for an open conflict", () => {
    const editor = buildLineEditor(regions, none);
    expect(editor.aRows.map((r) => r.conflict)).toEqual([false, true, true, false]);
    expect(editor.outRows.filter((r) => r.kind === "placeholder")).toHaveLength(1);
    expect(editor.aAll).toBe(false);
  });

  it("reflects picks as ticked rows and output lines", () => {
    const editor = buildLineEditor(regions, (idx) => new Set(idx === 1 ? ["a:1", "b:0"] : []));
    expect(editor.aRows.map((r) => r.picked)).toEqual([false, false, true, false]);
    expect([editor.aAll, editor.aSome, editor.bAll]).toEqual([false, true, true]);
    expect(editor.outRows.flatMap((r) => (r.kind === "line" && r.removable ? [r.text] : []))).toEqual(["a2", "b1"]);
  });

  it("shows typed lines as the output, tagged as neither side", () => {
    const editor = buildLineEditor(regions, none, (idx) => (idx === 1 ? ["merged"] : undefined));
    expect(editor.outRows.filter((r) => r.kind === "line" && r.side === "ai")).toHaveLength(1);
    expect(editor.outRows.some((r) => r.kind === "placeholder")).toBe(false);
  });
});
