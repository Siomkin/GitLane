import { describe, it, expect } from "vitest";
import type { CommitNode, RepoGraph } from "@/lib/api";
import { rangeEndpoints } from "./range";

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

/** `ids` in graph display order — newest first, parents pointing at older rows. */
const graph = (ids: { id: string; parents?: string[]; timestamp?: number }[]): RepoGraph => ({
  commits: ids
    .map((c) =>
      node({
        id: c.id,
        shortId: c.id,
        summary: `summary of ${c.id}`,
        parents: c.parents ?? [],
        timestamp: c.timestamp ?? 0,
      }),
    )
    .reverse() // display order is newest first; build oldest-first for readability
    .map((c, row) => ({ ...c, row })),
  edges: [],
  laneCount: 1,
  wipLane: null,
  head: ids[ids.length - 1]?.id ?? null,
  truncated: false,
});

describe("rangeEndpoints", () => {
  const linear = graph([
    { id: "a" },
    { id: "b", parents: ["a"] },
    { id: "c", parents: ["b"] },
    { id: "d", parents: ["c"] },
  ]);

  it("resolves two picks to oldest..newest regardless of click order", () => {
    const oneWay = rangeEndpoints(linear, ["d", "b"]);
    const otherWay = rangeEndpoints(linear, ["b", "d"]);
    expect(oneWay).toEqual(otherWay);
    expect(oneWay).toMatchObject({ oldest: { id: "b" }, newest: { id: "d" } });
  });

  it("diffs from the oldest pick's first parent, so its own change is included", () => {
    // Compare-with… parity (#692): base is b's parent, not b's tree.
    expect(rangeEndpoints(linear, ["d", "b"])).toMatchObject({ base: "a", head: "d" });
  });

  it("a root commit diffs from the empty tree, so its own change is included", () => {
    expect(rangeEndpoints(linear, ["c", "a"])).toMatchObject({
      oldest: { id: "a" },
      base: "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
      head: "c",
    });
    // SHA-256 repositories have their own empty tree.
    const [root, tip] = ["a".repeat(64), "b".repeat(64)];
    const sha256 = graph([{ id: root }, { id: tip, parents: [root] }]);
    expect(rangeEndpoints(sha256, [tip, root])?.base).toBe(
      "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321",
    );
  });

  it("follows ancestry over commit timestamps", () => {
    // A rebase/import can run author time backwards; the ancestor is still old.
    const rebased = graph([
      { id: "a", timestamp: 100 },
      { id: "b", parents: ["a"], timestamp: 90 },
      { id: "c", parents: ["b"], timestamp: 5 },
    ]);
    expect(rangeEndpoints(rebased, ["c", "a"])).toMatchObject({
      oldest: { id: "a" },
      newest: { id: "c" },
    });
  });

  it("reaches the oldest pick through a merge's second parent", () => {
    const merged = graph([
      { id: "a" },
      { id: "x", parents: ["a"], timestamp: 3 },
      { id: "b", parents: ["a"], timestamp: 2 },
      { id: "m", parents: ["b", "x"], timestamp: 4 },
    ]);
    expect(rangeEndpoints(merged, ["m", "x"])).toMatchObject({
      oldest: { id: "x" },
      newest: { id: "m" },
      base: "a",
      head: "m",
    });
  });

  it("is null for three picks, which always show the merged view", () => {
    expect(rangeEndpoints(linear, ["d", "b", "a"])).toBeNull();
  });

  it("falls back to commit time for picks on parallel lanes and diffs them directly", () => {
    // Two parallel branches sharing a common parent `m` — no ancestry between
    // `p` and `q`. Base must be `p` itself (NOT `p`'s parent `m`, which would
    // drop `p` from the diff completely!).
    const lanes = graph([
      { id: "m", timestamp: 5 },
      { id: "p", parents: ["m"], timestamp: 10 },
      { id: "q", parents: ["m"], timestamp: 20 },
    ]);
    const range = rangeEndpoints(lanes, ["q", "p"]);
    expect(range).toMatchObject({ oldest: { id: "p" }, newest: { id: "q" } });
    expect(range).toMatchObject({ base: "p", head: "q" });
  });

  it("breaks a timestamp tie by graph row order (later row is older)", () => {
    const tied = graph([
      { id: "p", timestamp: 10 },
      { id: "q", timestamp: 10 },
    ]);
    // Display order [q, p]: q is the newer row, so p is treated as the older.
    expect(rangeEndpoints(tied, ["p", "q"])).toMatchObject({
      oldest: { id: "p" },
      newest: { id: "q" },
    });
  });

  it("is null without a graph, a second pick, or picks missing from the window", () => {
    expect(rangeEndpoints(null, ["b", "d"])).toBeNull();
    expect(rangeEndpoints(linear, ["d"])).toBeNull();
    expect(rangeEndpoints(linear, ["d", "ghost"])).toBeNull();
  });

  it("never lets a stash node stand in for a pick", () => {
    const withStash: RepoGraph = {
      ...linear,
      commits: [
        ...linear.commits,
        node({ id: "stash-1", stash: { index: 0, message: "WIP" }, timestamp: 99 }),
      ],
    };
    expect(rangeEndpoints(withStash, ["d", "stash-1"])).toBeNull();
  });
});
