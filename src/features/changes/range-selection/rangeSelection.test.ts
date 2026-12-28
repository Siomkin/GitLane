import { describe, it, expect } from "vitest";
import type { CommitNode, RepoGraph } from "@/lib/api";
import { rangeEndpoints } from "@/store/selection";
import {
  rangeCommitRows,
  rangeDisplay,
  rangeDisclosure,
  selectedCommitsInRange,
} from "./rangeSelection";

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
    const display = rangeDisplay(graph, ["c2", "c1"], "c1", "c2");
    expect(display.swapped).toBe(false);
    expect(display.left).toMatchObject({ id: "c1", shortId: "aaa111", summary: "older commit" });
    expect(display.right).toMatchObject({ id: "c2", shortId: "bbb222" });
  });

  it("flips the endpoints when the route is swapped", () => {
    const display = rangeDisplay(graph, ["c2", "c1"], "c2", "c1");
    expect(display.swapped).toBe(true);
    expect(display.left).toMatchObject({ id: "c2" });
    expect(display.right).toMatchObject({ id: "c1" });
  });

  it("degrades to null rows when the graph can't resolve the picks", () => {
    const display = rangeDisplay(null, ["c2", "c1"], "c1", "c2");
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

describe("selectedCommitsInRange", () => {
  it("leaves the older pick, the baseline, out of the count in both directions", () => {
    const rootGraph: RepoGraph = {
      ...graph,
      commits: [
        node({ id: "tip", parents: ["middle"], row: 0 }),
        node({ id: "middle", parents: ["root"], row: 1 }),
        node({ id: "root", parents: [], row: 2 }),
      ],
    };
    const { base, head } = rangeEndpoints(rootGraph, ["tip", "root"])!;
    const forward = selectedCommitsInRange(rootGraph, ["tip", "root"], base, head);
    const swapped = selectedCommitsInRange(rootGraph, ["tip", "root"], head, base);
    expect(forward).toBe(1);
    expect(swapped).toBe(1);
    expect(rangeDisclosure(2, forward)).toEqual({ count: 2, extra: 1 });
  });

  it("counts selected commits on both sides of a divergent range in both directions", () => {
    // m ← p1 ← p2 and m ← q1 ← q2: picking p2 + q2 compares p2..q2 directly.
    // Symmetric diff is {p1, p2, q1, q2} (ahead = 2, behind = 2 -> spanned = 4);
    // both p2 and q2 are inside it, while p1 and q1 are unselected (extra = 2).
    const divergent: RepoGraph = {
      commits: [
        node({ id: "q2", parents: ["q1"], row: 0 }),
        node({ id: "q1", parents: ["m"], row: 1 }),
        node({ id: "p2", parents: ["p1"], row: 2 }),
        node({ id: "p1", parents: ["m"], row: 3 }),
        node({ id: "m", parents: [], row: 4 }),
      ],
      edges: [],
      laneCount: 2,
      wipLane: null,
      head: "q2",
      truncated: false,
    };

    const forward = selectedCommitsInRange(divergent, ["q2", "p2"], "p2", "q2");
    const swapped = selectedCommitsInRange(divergent, ["q2", "p2"], "q2", "p2");
    expect(forward).toBe(2);
    expect(swapped).toBe(2);
    expect(rangeDisclosure(4, forward)).toEqual({ count: 4, extra: 2 });
    expect(rangeDisclosure(4, swapped)).toEqual({ count: 4, extra: 2 });
  });
});

describe("rangeCommitRows", () => {
  const graphOf = (rows: [id: string, ...parents: string[]][]): RepoGraph => ({
    ...graph,
    commits: rows.map(([id, ...parents], row) => node({ id, parents, row })),
  });
  /** Row ids in both directions, which must always agree. */
  const ids = (g: RepoGraph, base: string, head: string) => {
    const forward = rangeCommitRows(g, base, head).map((r) => r.id);
    expect(rangeCommitRows(g, head, base).map((r) => r.id)).toEqual(forward);
    return forward;
  };

  it("lists the commit between two picks, without the base (#881)", () => {
    const linear = graphOf([["c", "b"], ["b", "a"], ["a", "p"], ["p"]]);
    expect(ids(linear, "p", "c")).toEqual(["c", "b", "a"]);
  });

  it("leaves out another branch's commit that only sits between the rows", () => {
    // main: tag ← squash ← tip, with an unmerged branch commit drawn between.
    const lanes = graphOf([["tip", "squash"], ["squash", "tag"], ["branch", "tag"], ["tag", "p"], ["p"]]);
    expect(ids(lanes, "p", "tip")).toEqual(["tip", "squash", "tag"]);
    // Picking the branch commit itself compares the two sides, so it is listed.
    expect(ids(lanes, "branch", "tip")).toEqual(["tip", "squash", "branch"]);
  });

  it("lists both sides of two branch tips, without the shared commit", () => {
    const lanes = graphOf([["q2", "q1"], ["p2", "p1"], ["q1", "m"], ["p1", "m"], ["m"]]);
    expect(ids(lanes, "p2", "q2")).toEqual(["q2", "p2", "q1", "p1"]);
  });

  it("leaves the older pick, the baseline, out of the list (#889)", () => {
    const linear = graphOf([["tip", "middle"], ["middle", "root"], ["root"]]);
    const { base, head } = rangeEndpoints(linear, ["root", "tip"])!;
    expect(ids(linear, base, head)).toEqual(["tip", "middle"]);
  });

  it("keeps to loaded commits when the base is outside the window", () => {
    expect(ids(graphOf([["c", "b"], ["b", "a"], ["a", "gone"]]), "gone", "c")).toEqual([
      "c",
      "b",
      "a",
    ]);
    expect(rangeCommitRows(null, "a", "c")).toEqual([]);
  });
});
