import { describe, it, expect } from "vitest";
import type { RepoGraph } from "@/lib/api";
import {
  buildCommitBatchPlan,
  buildSquashMessage,
  COMMIT_DIFF_ROUTE,
  commitDiffRoute,
  commitDiffRouteFromRepo,
  computeSelection,
  getSquashEligibility,
  isCommitReachableFromRemote,
  sameCommitDiffRoute,
  selectionForContextMenu,
  validateSquashRange,
  workingRange,
} from "./selection";

// `computeSelection` ranges over exactly the id list it is given, never beyond
// it — so a caller that passes a subset (a view that hides rows) gets a range
// confined to that subset. The History view no longer hides rows (search dims
// non-matches), so it ranges over the full DAG; these tests still pin the
// underlying contract for any view that does pass a narrowed list.
describe("computeSelection — shift range is confined to the provided id list", () => {
  it("ranges over the visible subset, never the hidden commits between them", () => {
    // Full DAG order is a,b,c,d,e but the filter hides b and d.
    const visible = ["a", "c", "e"];
    const res = computeSelection({ ids: visible, selected: ["a"], anchor: "a" }, "e", { shift: true });
    expect(res.selected).toEqual(["a", "c", "e"]);
    expect(res.selected).not.toContain("b");
    expect(res.selected).not.toContain("d");
  });

  it("contrast: the same shift over the full order would include the hidden ones", () => {
    const full = ["a", "b", "c", "d", "e"];
    const res = computeSelection({ ids: full, selected: ["a"], anchor: "a" }, "e", { shift: true });
    expect(res.selected).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("falls back to single-select when the anchor was filtered out of the list", () => {
    const res = computeSelection({ ids: ["a", "c", "e"], selected: ["b"], anchor: "b" }, "e", { shift: true });
    expect(res.selected).toEqual(["e"]);
    expect(res.anchor).toBe("e");
  });
});

const graph = (ids: string[], remoteTips: string[] = []): RepoGraph => ({
  commits: ids.map((id, index) => ({
    id,
    shortId: id,
    summary: id,
    body: "",
    authorName: "",
    authorEmail: "",
    timestamp: 0,
    parents: index === ids.length - 1 ? ["parent-of-oldest"] : [ids[index + 1]],
    lane: 0,
    row: index,
    color: 0,
    refs: remoteTips.includes(id) ? [{ name: `origin/${id}`, kind: "remote" }] : [],
  })),
  edges: [],
  laneCount: 1,
  wipLane: null,
  head: ids[0] ?? null,
  truncated: false,
});

// Two first-parent commits (A → B) with an in-window stash node interleaved
// between them — the shape the Rust layout now produces (commit, stash, commit).
const graphWithInterleavedStash = (): RepoGraph => ({
  commits: [
    { id: "A", shortId: "A", summary: "A", body: "", authorName: "", authorEmail: "", timestamp: 0, parents: ["B"], lane: 0, row: 0, refs: [] },
    { id: "s0", shortId: "s0", summary: "WIP", body: "", authorName: "", authorEmail: "", timestamp: 0, parents: ["A"], lane: 1, row: 1, refs: [], stash: { index: 0, message: "WIP" } },
    { id: "B", shortId: "B", summary: "B", body: "", authorName: "", authorEmail: "", timestamp: 0, parents: ["parent-of-B"], lane: 0, row: 2, refs: [] },
  ],
  edges: [],
  laneCount: 2,
  wipLane: null,
  head: "A",
  truncated: false,
});

describe("buildCommitBatchPlan", () => {
  it("treats commits straddling an injected stash node as one contiguous range", () => {
    // A and B are first-parent adjacent but a stash node sits between them in
    // graph.commits; contiguity must ignore the stash node, not split the range.
    const plan = buildCommitBatchPlan(graphWithInterleavedStash(), ["A", "B"]);
    expect(plan.compareRange).toEqual({ base: "parent-of-B", head: "A" });
  });

  it("cherry-picks oldest-first, reverts newest-first, and includes the oldest change", () => {
    const plan = buildCommitBatchPlan(graph(["newest", "middle", "oldest"]), [
      "newest",
      "middle",
      "oldest",
    ]);
    expect(plan.cherryPickOrder).toEqual(["oldest", "middle", "newest"]);
    expect(plan.revertOrder).toEqual(["newest", "middle", "oldest"]);
    expect(plan.compareRange).toEqual({ base: "parent-of-oldest", head: "newest" });
  });

  it("does not pretend a disjoint additive selection is one compare range", () => {
    const plan = buildCommitBatchPlan(graph(["a", "b", "c"]), ["a", "c"]);
    expect(plan.compareRange).toBeNull();
  });

  it("does not treat adjacent rows from different ancestry paths as one range", () => {
    const branched = graph(["a", "b", "c"]);
    branched.commits[0].parents = ["c"];
    const plan = buildCommitBatchPlan(branched, ["a", "b"]);
    expect(plan.compareRange).toBeNull();
  });
});

describe("workingRange", () => {
  it("spans the unpicked commits between the endpoints and counts them", () => {
    // a (HEAD) + c picked, b sits between: base..worktree cannot skip b.
    const range = workingRange(graph(["a", "b", "c"]), ["a", "c"]);
    expect(range).toEqual({ base: "parent-of-oldest", spanned: 3 });
  });

  it("refuses a commit that is not on HEAD's first-parent line", () => {
    // "side" sits below HEAD in graph rows but hangs off another lane, so a
    // base..worktree range from it would compare unrelated history.
    const branched = graph(["a", "b"]);
    branched.commits.push({
      ...branched.commits[1],
      id: "side",
      shortId: "side",
      parents: ["parent-of-oldest"],
      lane: 1,
      row: 2,
    });
    expect(workingRange(branched, ["a", "side"])).toBeNull();
  });

  it("refuses a pick that does not reach HEAD", () => {
    // b..worktree would also contain a, which the user neither picked nor sees.
    expect(workingRange(graph(["a", "b", "c"]), ["b", "c"])).toBeNull();
  });

  it("refuses a root commit, which has nothing to diff against", () => {
    const single = graph(["only"]);
    single.commits[0].parents = [];
    expect(workingRange(single, ["only"])).toBeNull();
  });
});

describe("selectionForContextMenu", () => {
  it("preserves a multi-selection when right-clicking one of its commits", () => {
    const selected = ["a", "b"];
    expect(selectionForContextMenu(selected, "b")).toBe(selected);
  });

  it("targets only a newly right-clicked commit", () => {
    expect(selectionForContextMenu(["a", "b"], "c")).toEqual(["c"]);
  });
});

describe("getSquashEligibility", () => {
  it("squashes a contiguous range that straddles an injected stash node", () => {
    expect(getSquashEligibility(graphWithInterleavedStash(), ["A", "B"])).toEqual({
      ok: true,
      parent: "parent-of-B",
      newest: "A",
      atTip: true,
    });
  });

  it("allows a contiguous unpublished range ending at HEAD", () => {
    const g = graph(["newest", "middle", "oldest", "base"]);
    expect(getSquashEligibility(g, ["newest", "middle"])).toEqual({
      ok: true,
      parent: "oldest",
      newest: "newest",
      atTip: true,
    });
    expect(validateSquashRange(g, ["newest", "middle"])).toEqual({
      parent: "oldest",
      newest: "newest",
      atTip: true,
    });
  });

  it("allows a contiguous range below HEAD, which replays the commits above it", () => {
    const g = graph(["head", "middle", "oldest", "base"]);
    expect(getSquashEligibility(g, ["middle", "oldest"])).toEqual({
      ok: true,
      parent: "base",
      newest: "middle",
      atTip: false,
    });
  });

  it("rejects a range whose replay would have to cross a merge commit", () => {
    const g = graph(["head", "middle", "oldest", "base"]);
    g.commits[0].parents = ["middle", "side"];
    expect(getSquashEligibility(g, ["middle", "oldest"])).toEqual({
      ok: false,
      reason: "Can't squash across a merge commit",
    });
  });

  it("rejects a selection that is not on HEAD's first-parent line", () => {
    const g = graph(["head", "middle", "oldest", "base"]);
    g.commits.push({ ...g.commits[1], id: "side", shortId: "side", parents: ["base"], lane: 1, row: 4 });
    expect(getSquashEligibility(g, ["side", "oldest"])).toEqual({
      ok: false,
      reason: "Can only squash commits on the checked-out branch",
    });
  });

  it("rejects a selection that repeats one commit instead of naming two", () => {
    expect(getSquashEligibility(graph(["head", "middle", "oldest"]), ["middle", "middle"])).toEqual({
      ok: false,
      reason: "Can only squash distinct commits",
    });
  });

  it("terminates on a corrupt parent chain that cycles instead of hanging the menu", () => {
    const g = graph(["head", "middle", "oldest"]);
    g.commits[2].parents = ["head"]; // oldest -> head, a cycle back to the tip
    expect(getSquashEligibility(g, ["middle", "missing"]).ok).toBe(false);
  });

  it("rejects a commit above the range that has already been pushed", () => {
    // Squashing below a pushed commit would rewrite it too.
    const g = graph(["head", "middle", "oldest", "base"], ["head"]);
    expect(getSquashEligibility(g, ["middle", "oldest"])).toEqual({
      ok: false,
      reason: "Can only squash commits that have not been pushed",
    });
  });

  it("rejects commits already reachable from a remote ref", () => {
    expect(getSquashEligibility(graph(["head", "middle", "oldest"], ["head"]), ["head", "middle"])).toEqual({
      ok: false,
      reason: "Can only squash commits that have not been pushed",
    });
  });

  it("allows local commits above the remote tip", () => {
    expect(getSquashEligibility(graph(["head", "middle", "origin-tip"], ["origin-tip"]), ["head", "middle"])).toEqual({
      ok: true,
      parent: "origin-tip",
      newest: "head",
      atTip: true,
    });
  });
});

describe("buildSquashMessage", () => {
  // A newest-first graph carrying real summaries + bodies, like the Rust layout.
  const rich = (): RepoGraph => ({
    commits: [
      { id: "c", shortId: "c", summary: "feat: newest", body: "", authorName: "", authorEmail: "", timestamp: 0, parents: ["b"], lane: 0, row: 0, refs: [] },
      { id: "b", shortId: "b", summary: "fix: middle", body: "details", authorName: "", authorEmail: "", timestamp: 0, parents: ["a"], lane: 0, row: 1, refs: [] },
      { id: "a", shortId: "a", summary: "feat: oldest", body: "", authorName: "", authorEmail: "", timestamp: 0, parents: ["base"], lane: 0, row: 2, refs: [] },
    ],
    edges: [],
    laneCount: 1,
    wipLane: null,
    head: "c",
    truncated: false,
  });

  it("concatenates the selected messages oldest-first so the subject stays valid", () => {
    // Passed newest-first (as the menu does); graph order drives the output.
    expect(buildSquashMessage(rich(), ["c", "b", "a"])).toBe(
      "feat: oldest\n\nfix: middle\n\ndetails\n\nfeat: newest",
    );
  });

  it("only includes the selected commits", () => {
    expect(buildSquashMessage(rich(), ["c", "b"])).toBe("fix: middle\n\ndetails\n\nfeat: newest");
  });

  it("returns an empty string for an empty selection or missing graph", () => {
    expect(buildSquashMessage(rich(), [])).toBe("");
    expect(buildSquashMessage(null, ["c"])).toBe("");
  });
});

describe("commitDiffRoute", () => {
  const cases: Array<{
    name: string;
    input: Parameters<typeof commitDiffRoute>[0];
    out: ReturnType<typeof commitDiffRoute>;
  }> = [
    {
      name: "commits + WIP is a working-tree union",
      input: {
        source: "commit",
        wipSelected: true,
        selectedCommit: "tip",
        selectionDiff: { commits: ["tip", "older"], workingBase: "base" },
      },
      out: { kind: "workingUnion", base: "base" },
    },
    {
      name: "plain WIP whose tip was republished by a refresh still routes to working",
      input: {
        source: "commit",
        wipSelected: true,
        selectedCommit: "tip",
        selectionDiff: null,
      },
      out: { kind: "working", staged: false },
    },
    {
      name: "WIP plus a commit set without a workingBase is still working, not a selection",
      input: {
        source: "commit",
        wipSelected: true,
        selectedCommit: "c1",
        selectionDiff: { commits: ["c1"] },
      },
      out: { kind: "working", staged: false },
    },
    {
      name: "a multi-commit union without WIP is a selection",
      input: {
        source: "commit",
        wipSelected: false,
        selectedCommit: "c1",
        selectionDiff: { commits: ["c1", "c2"] },
      },
      out: { kind: "selection", commits: ["c1", "c2"] },
    },
    {
      name: "a single focused commit is a commit",
      input: {
        source: "commit",
        wipSelected: false,
        selectedCommit: "c1",
        selectionDiff: null,
      },
      out: { kind: "commit", oid: "c1" },
    },
    {
      name: "an unstaged file is the working tree even when a union is selected",
      input: {
        source: "unstaged",
        wipSelected: true,
        selectedCommit: "tip",
        selectionDiff: { commits: ["tip"], workingBase: "base" },
      },
      out: { kind: "working", staged: false },
    },
    {
      name: "a staged file is the index vs HEAD",
      input: {
        source: "staged",
        wipSelected: false,
        selectedCommit: null,
        selectionDiff: null,
      },
      out: { kind: "working", staged: true },
    },
    {
      name: "commit source with nothing selected falls through to the working tree",
      input: {
        source: "commit",
        wipSelected: false,
        selectedCommit: null,
        selectionDiff: null,
      },
      out: { kind: "working", staged: false },
    },
  ];

  for (const { name, input, out } of cases) {
    it(name, () => {
      expect(commitDiffRoute(input)).toEqual(out);
    });
  }
});

describe("commitDiffRouteFromRepo", () => {
  const state = {
    wipSelected: false,
    selectedCommit: null,
    selectedCommits: [],
    selectionDiff: null,
  };

  it("routes a multi-commit pick whose union has not loaded yet as a selection", () => {
    // `selectionDiff` lands a tick after the pick. Without the fallback the
    // route would be the focus commit alone, so the readers that share this
    // assembly would disagree with the ones that wait for the union.
    expect(
      commitDiffRouteFromRepo({ ...state, selectedCommit: "tip", selectedCommits: ["tip", "older"] }),
    ).toEqual({ kind: COMMIT_DIFF_ROUTE.Selection, commits: ["tip", "older"] });
  });

  it("keeps a single-commit pick on that commit", () => {
    expect(
      commitDiffRouteFromRepo({ ...state, selectedCommit: "tip", selectedCommits: ["tip"] }),
    ).toEqual({ kind: COMMIT_DIFF_ROUTE.Commit, oid: "tip" });
  });

  it("prefers the loaded union over the fallback", () => {
    expect(
      commitDiffRouteFromRepo({
        ...state,
        wipSelected: true,
        selectedCommit: "tip",
        selectedCommits: ["tip", "older"],
        selectionDiff: { commits: ["tip", "older"], workingBase: "base" },
      }),
    ).toEqual({ kind: COMMIT_DIFF_ROUTE.WorkingUnion, base: "base" });
  });
});

// Issue #692: the range view routes a multi-commit selection to the accumulated
// diff between its endpoints (Compare-with… semantics) instead of the union.
describe("commitDiffRoute — range view", () => {
  const rangeGraph: RepoGraph = {
    commits: [
      { id: "c3", parents: ["c2"] },
      { id: "c2", parents: ["c1"] },
      { id: "c1", parents: ["c0"] },
    ].map((c, index, all) => ({
      id: c.id,
      shortId: c.id,
      summary: `summary of ${c.id}`,
      body: "",
      authorName: "Ada",
      authorEmail: "",
      timestamp: 30 - index * 10,
      parents: c.parents,
      lane: 0,
      row: all.length - 1 - index,
      refs: [],
    })),
    edges: [],
    laneCount: 1,
    wipLane: null,
    head: "c3",
    truncated: false,
  };
  const base: Parameters<typeof commitDiffRoute>[0] = {
    source: "commit",
    wipSelected: false,
    selectedCommit: "c3",
    selectionDiff: { commits: ["c3", "c1"] },
  };

  it("routes a two-commit pick in range mode to the accumulated range", () => {
    expect(commitDiffRoute({ ...base, graph: rangeGraph, selectionView: "range" })).toEqual({
      kind: COMMIT_DIFF_ROUTE.Range,
      base: "c0",
      head: "c3",
    });
  });

  it("is direction-independent: picking old-then-new resolves the same range", () => {
    expect(
      commitDiffRoute({
        ...base,
        selectionDiff: { commits: ["c1", "c3"] },
        graph: rangeGraph,
        selectionView: "range",
      }),
    ).toEqual({ kind: COMMIT_DIFF_ROUTE.Range, base: "c0", head: "c3" });
  });

  it("swapped flips base and head (display direction only)", () => {
    expect(
      commitDiffRoute({ ...base, graph: rangeGraph, selectionView: "range", rangeSwapped: true }),
    ).toEqual({ kind: COMMIT_DIFF_ROUTE.Range, base: "c3", head: "c0" });
  });

  it("three picks stay merged even when Range is the saved choice", () => {
    expect(
      commitDiffRoute({
        ...base,
        selectionDiff: { commits: ["c3", "c2", "c1"] },
        graph: rangeGraph,
        selectionView: "range",
      }),
    ).toEqual({ kind: COMMIT_DIFF_ROUTE.Selection, commits: ["c3", "c2", "c1"] });
  });

  it("a Shift pick that catches another lane's commit stays merged (#881)", () => {
    // `x` sits between the rows of a → b → c but is not on their line. As a
    // range this pick used to start at `a` itself and lose a's own change.
    const [row] = rangeGraph.commits;
    const lanes: RepoGraph = {
      ...rangeGraph,
      commits: [
        { ...row, id: "c", parents: ["b"], timestamp: 50 },
        { ...row, id: "b", parents: ["a"], timestamp: 40 },
        { ...row, id: "x", parents: ["p"], timestamp: 30 },
        { ...row, id: "a", parents: ["p"], timestamp: 20 },
        { ...row, id: "p", parents: ["o"], timestamp: 10 },
      ],
    };
    const route = (commits: string[]) =>
      commitDiffRoute({ ...base, selectionDiff: { commits }, graph: lanes, selectionView: "range" });
    expect(route(["c", "b", "x", "a"])).toEqual({
      kind: COMMIT_DIFF_ROUTE.Selection,
      commits: ["c", "b", "x", "a"],
    });
    expect(route(["a", "c"])).toEqual({ kind: COMMIT_DIFF_ROUTE.Range, base: "p", head: "c" });
  });

  it("without the view knobs it stays the merged selection (pre-range callers)", () => {
    expect(commitDiffRoute(base)).toEqual({
      kind: COMMIT_DIFF_ROUTE.Selection,
      commits: ["c3", "c1"],
    });
  });

  it("falls back to the merged selection when the endpoints can't resolve", () => {
    expect(commitDiffRoute({ ...base, graph: null, selectionView: "range" })).toEqual({
      kind: COMMIT_DIFF_ROUTE.Selection,
      commits: ["c3", "c1"],
    });
    expect(
      commitDiffRoute({
        ...base,
        selectionDiff: { commits: ["c3", "ghost"] },
        graph: rangeGraph,
        selectionView: "range",
      }),
    ).toEqual({ kind: COMMIT_DIFF_ROUTE.Selection, commits: ["c3", "ghost"] });
  });

  it("a single commit never routes to the range", () => {
    expect(
      commitDiffRoute({
        ...base,
        selectionDiff: null,
        graph: rangeGraph,
        selectionView: "range",
      }),
    ).toEqual({ kind: COMMIT_DIFF_ROUTE.Commit, oid: "c3" });
  });

  it("commits + WIP keep the working union even in range mode", () => {
    expect(
      commitDiffRoute({
        ...base,
        wipSelected: true,
        selectionDiff: { commits: ["c3", "c1"], workingBase: "c1" },
        graph: rangeGraph,
        selectionView: "range",
      }),
    ).toEqual({ kind: COMMIT_DIFF_ROUTE.WorkingUnion, base: "c1" });
  });

  it("commitDiffRouteFromRepo threads the view knobs through", () => {
    expect(
      commitDiffRouteFromRepo({
        wipSelected: false,
        selectedCommit: "c3",
        selectedCommits: ["c3", "c1"],
        selectionDiff: { commits: ["c3", "c1"] },
        graph: rangeGraph,
        selectionView: "range",
        rangeSwapped: true,
      }),
    ).toEqual({ kind: COMMIT_DIFF_ROUTE.Range, base: "c3", head: "c0" });
  });
});

describe("isCommitReachableFromRemote", () => {
  it("walks remote refs through their parents", () => {
    const g = graph(["local-head", "remote-tip", "remote-parent"], ["remote-tip"]);
    expect(isCommitReachableFromRemote(g, "local-head")).toBe(false);
    expect(isCommitReachableFromRemote(g, "remote-tip")).toBe(true);
    expect(isCommitReachableFromRemote(g, "remote-parent")).toBe(true);
  });
});

describe("buildCommitBatchPlan mixed mergeness", () => {
  const graphOf = (rows: { id: string; parents: string[] }[]) =>
    ({ commits: rows.map((r) => ({ ...r, kind: "commit" })) }) as never;

  it("flags a selection holding both a merge and an ordinary commit", () => {
    const plan = buildCommitBatchPlan(
      graphOf([
        { id: "merge", parents: ["a", "b"] },
        { id: "plain", parents: ["a"] },
      ]),
      ["merge", "plain"],
    );
    expect(plan.mixedMergeness).toBe(true);
  });

  it("does not flag an all-ordinary selection", () => {
    const plan = buildCommitBatchPlan(
      graphOf([
        { id: "one", parents: ["base"] },
        { id: "two", parents: ["one"] },
      ]),
      ["one", "two"],
    );
    expect(plan.mixedMergeness).toBe(false);
  });

  it("does not flag an all-merge selection", () => {
    const plan = buildCommitBatchPlan(
      graphOf([
        { id: "m1", parents: ["a", "b"] },
        { id: "m2", parents: ["c", "d"] },
      ]),
      ["m1", "m2"],
    );
    expect(plan.mixedMergeness).toBe(false);
  });
});

// The stale-response guard's route identity: two routes are the same only when
// they would fetch the same diff.
describe("sameCommitDiffRoute", () => {
  it("matches range routes by both endpoints, order-sensitively", () => {
    const a = { kind: COMMIT_DIFF_ROUTE.Range, base: "c0", head: "c3" };
    expect(sameCommitDiffRoute(a, { kind: COMMIT_DIFF_ROUTE.Range, base: "c0", head: "c3" })).toBe(true);
    // A swap is a different diff — the guard must not let it publish over.
    expect(sameCommitDiffRoute(a, { kind: COMMIT_DIFF_ROUTE.Range, base: "c3", head: "c0" })).toBe(false);
    expect(sameCommitDiffRoute(a, { kind: COMMIT_DIFF_ROUTE.Selection, commits: ["c3", "c1"] })).toBe(false);
  });
});
