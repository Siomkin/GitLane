import { describe, expect, it } from "vitest";
import type { ConflictFileContent } from "@/lib/api";
import { layoutFile } from "./layout";
import { mergeFileOf } from "./mergeBlocks";
import { baseMarksFor, marksFor } from "./wordMarks";

// Yours added "left" on top, both changed "old", Theirs added "right" below.
const content: ConflictFileContent = {
  path: "f.ts",
  content: "left\nstart\n<<<<<<< HEAD\nold mine\n=======\nold yours\nmore\n>>>>>>> x\nend\nright\n",
  binary: false,
  tooLarge: false,
  base: "start\nold\nend\n",
  ours: "left\nstart\nold mine\nend\n",
  theirs: "start\nold yours\nmore\nend\nright\n",
};
const file = mergeFileOf(content);
const print = "p";

describe("layoutFile", () => {
  it("gives a block the same rows in every column", () => {
    const { items, rows } = layoutFile(file, {}, {});
    expect(items.map((i) => [i.block.kind, i.top, i.height])).toEqual([
      ["left", 0, 1],
      ["context", 1, 1],
      ["conflict", 2, 2], // the ancestor line, beside two incoming lines
      ["context", 4, 1],
      ["right", 5, 1],
    ]);
    expect(rows).toBe(6);
  });

  it("shows the ancestor until something is decided", () => {
    const open = layoutFile(file, {}, {}).items;
    expect(open[0]).toMatchObject({ placeholder: true, result: [], decided: false });
    expect(open[2]).toMatchObject({ result: ["old"], conflictNo: 1, decided: false });

    const done = layoutFile(file, { 1: { kind: "whole", decision: "both", print } }, { 0: { kind: "apply" } }).items;
    expect(done[0]).toMatchObject({ placeholder: false, result: ["left"], decided: true });
    expect(done[2]).toMatchObject({ result: ["old mine", "old yours", "more"], decided: true, height: 3 });
    // Line numbers follow what the Result holds right now.
    expect(done[3].startNo).toEqual({ ours: 4, result: 6, theirs: 4 });
  });

  it("shows an agent's whole-file rewrite as one block", () => {
    const { items } = layoutFile(file, {}, {}, "a\nb\n");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ rewrite: true, result: ["a", "b"] });
  });
});

describe("marksFor", () => {
  const conflict = file.blocks[2];
  it("marks what a side changed against the ancestor", () => {
    const [[from, to]] = marksFor(conflict, "ours", 0)!;
    expect("old mine".slice(from, to).trim()).toBe("mine");
    expect(marksFor(conflict, "theirs", 1)).toBeUndefined();
  });

  it("leaves one-side additions to the tint", () => {
    expect(marksFor(file.blocks[0], "ours", 0)).toBeUndefined();
  });

  it("marks the ancestor's words that either side changed", () => {
    const block = { ...file.blocks[2], base: ["f(a, b)", "gone"], ours: ["f(x, b)", "gone"], theirs: ["f(a, y)"] };
    expect(baseMarksFor(block, 0)).toEqual([[2, 3], [5, 6]]);
    expect(baseMarksFor(block, 1)).toEqual([]);
  });
});
