import { describe, it, expect } from "vitest";
import type { CommitNode, RepoGraph } from "@/lib/api";
import { rangeDisplay, rangeDisclosure } from "./rangeSelection";

const node = (over: Partial<CommitNode>): CommitNode => ({
  id: "c",
  shortId: "c",
  summary: "",
  body: "",
  authorName: "Ada",
  authorEmail: "",
  timestamp: 0,
  parents: [],
  lane: 0,
  row: 0,
  refs: [],
  ...over,
});

const graph: RepoGraph = {
  commits: [
    node({ id: "c2", shortId: "bbb222", summary: "newer commit", parents: ["c1"], row: 0 }),
    node({ id: "c1", shortId: "aaa111", summary: "older commit", parents: ["c0"], row: 1 }),
    node({ id: "c0", shortId: "000ccc", summary: "root", row: 2 }),
  ],
  edges: [],
  laneCount: 1,
  wipLane: null,
  head: "c2",
  truncated: false,
};

describe("rangeDisplay", () => {
  it("shows oldest on the left for the natural direction", () => {
    const display = rangeDisplay(graph, ["c2", "c1"], "c0", "c2");
    expect(display.swapped).toBe(false);
    expect(display.left).toMatchObject({ id: "c1", shortId: "aaa111", summary: "older commit" });
    expect(display.right).toMatchObject({ id: "c2", shortId: "bbb222" });
  });

  it("flips the endpoints when the route is swapped", () => {
    const display = rangeDisplay(graph, ["c2", "c1"], "c2", "c0");
    expect(display.swapped).toBe(true);
    expect(display.left).toMatchObject({ id: "c2" });
    expect(display.right).toMatchObject({ id: "c1" });
  });

  it("degrades to null rows when the graph can't resolve the picks", () => {
    const display = rangeDisplay(null, ["c2", "c1"], "c0", "c2");
    expect(display.swapped).toBe(false);
    expect(display.left).toBeNull();
    expect(display.right).toBeNull();
  });
});

describe("rangeDisclosure", () => {
  it("counts the commits the range spans and those never selected", () => {
    // Two picks spanning five commits: three in between were not selected.
    expect(rangeDisclosure(5, 2)).toEqual({ count: 5, extra: 3 });
  });

  it("has no extra when the range covers exactly the picks", () => {
    expect(rangeDisclosure(2, 2)).toEqual({ count: 2, extra: 0 });
  });

  it("never goes negative when lanes make the span smaller than the pick", () => {
    expect(rangeDisclosure(1, 3)).toEqual({ count: 1, extra: 0 });
  });
});
