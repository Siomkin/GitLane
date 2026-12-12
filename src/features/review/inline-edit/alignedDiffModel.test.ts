import { expect, it } from "vitest";
import { alignedDiffModel } from "./alignedDiffModel";

it("maps replacements, insertions and deleted blocks to baseline rows", () => {
  const model = alignedDiffModel("a\nb\nc\nd\ne", "a\nx\nd\ny\ne");
  expect(model?.anchors).toEqual([0, 1, 3, 4, 4]);
  expect(model?.removed).toEqual(new Set([1, 2]));
  expect(model?.changes.tags).toEqual(["none", "modified", "none", "added", "none"]);
  expect(model?.changes.deletedBefore.has(2)).toBe(true);
  expect(alignedDiffModel("", "new")?.changes.tags).toEqual(["added"]);
  expect(alignedDiffModel("one\n", "one\ntwo")?.removed.size).toBe(0);
});

it("bounds both sides before allocating rows", () => {
  const large = "\n".repeat(20_000);
  expect(alignedDiffModel(large, "")).toBeNull();
  expect(alignedDiffModel("", large)).toBeNull();
});

it("highlights large new or cleared files without hitting the Myers trace budget", () => {
  const many = Array.from({ length: 1_500 }, (_, i) => `line ${i}`).join("\n");
  const added = alignedDiffModel("", many);
  expect(added?.anchors).toHaveLength(1_500);
  expect(added?.anchors[1_499]).toBe(0);
  expect(added?.changes.tags).toHaveLength(1_500);
  expect(added?.changes.tags.every((tag) => tag === "added")).toBe(true);

  const cleared = alignedDiffModel(many, "");
  expect(cleared?.removed.size).toBe(1_500);
  expect(cleared?.anchors).toEqual([]);
  expect(cleared?.changes.deletedAtEnd).toBe(true);
});
