import { describe, expect, it } from "vitest";
import type { FileChange, FileDiff } from "@/lib/api";
import { buildStackedReviewModel } from "@/features/review/stacked-review/stackedReviewRows";
import {
  findCurrentStopIndex,
  nextStopAfterSettledEmpty,
  resolveSettledPending,
  stackedNavStops,
  StackedStopKind,
  stepStackedStop,
} from "./stackedHunkNav";

const change = (path: string): FileChange => ({
  path,
  status: "M",
  add: 2,
  del: 0,
  binary: false,
});

const diffWithHunks = (path: string, hunkCount: number): FileDiff => ({
  path,
  status: "M",
  add: hunkCount,
  del: 0,
  binary: false,
  truncated: false,
  hunks: Array.from({ length: hunkCount }, (_, i) => ({
    header: `@@ -${i * 10 + 1} +${i * 10 + 1} @@`,
    lines: [{ kind: "add", oldNo: null, newNo: i * 10 + 1, content: `${path} h${i}` }],
  })),
});

describe("stackedHunkNav", () => {
  it("collects loaded hunks and unloaded/evicted file stops in order, skipping collapsed and binary files", () => {
    const files = [
      change("a.ts"),
      change("collapsed.ts"),
      change("b.ts"),
      change("bin.png"),
      change("c.ts"),
    ];
    const model = buildStackedReviewModel(
      files,
      { "collapsed.ts": true },
      {
        "a.ts": diffWithHunks("a.ts", 2),
        "bin.png": { ...diffWithHunks("bin.png", 0), binary: true },
      },
      new Set(),
      { "c.ts": 120 },
    );

    const stops = stackedNavStops(model);
    expect(stops.map((s) => `${s.kind}:${s.filePath}`)).toEqual([
      "hunk:a.ts",
      "hunk:a.ts",
      "unloaded:b.ts",
      "unloaded:c.ts",
    ]);
    expect(stops[2].rowIndex).toBe(model.headerIndexByPath.get("b.ts"));
    expect(stops[3].rowIndex).toBe(model.headerIndexByPath.get("c.ts"));
  });

  it("keeps position by stable row key when earlier rows shift and falls back to unloaded stop on eviction", () => {
    const files = [change("a.ts"), change("b.ts")];
    const loaded = buildStackedReviewModel(
      files,
      {},
      { "a.ts": diffWithHunks("a.ts", 1), "b.ts": diffWithHunks("b.ts", 2) },
      new Set(),
      {},
    );
    const loadedStops = stackedNavStops(loaded);
    const bFirstKey = loadedStops[1].key;

    // Collapsing a.ts shifts b.ts indices up, but stable key lookup still lands on b.ts hunk 0 -> hunk 1.
    const collapsedA = buildStackedReviewModel(
      files,
      { "a.ts": true },
      { "a.ts": diffWithHunks("a.ts", 1), "b.ts": diffWithHunks("b.ts", 2) },
      new Set(),
      {},
    );
    const afterCollapseStops = stackedNavStops(collapsedA);
    expect(findCurrentStopIndex(afterCollapseStops, bFirstKey, "b.ts")).toBe(0);
    const next = stepStackedStop(afterCollapseStops, bFirstKey, "b.ts", 1);
    expect(next?.key).toBe(afterCollapseStops[1].key);

    // If b.ts is evicted back to placeholder, fallback anchors on b.ts's unloaded stop.
    const evictedB = buildStackedReviewModel(
      files,
      {},
      { "a.ts": diffWithHunks("a.ts", 1) },
      new Set(),
      { "b.ts": 80 },
    );
    const evictedStops = stackedNavStops(evictedB);
    expect(findCurrentStopIndex(evictedStops, bFirstKey, "b.ts")).toBe(1);
    expect(stepStackedStop(evictedStops, bFirstKey, "b.ts", -1)?.filePath).toBe("a.ts");
  });

  it("picks the next stop after an unloaded file settles with zero hunks", () => {
    const files = [change("a.ts"), change("empty.ts"), change("c.ts")];
    const model = buildStackedReviewModel(
      files,
      {},
      {
        "a.ts": diffWithHunks("a.ts", 1),
        "empty.ts": diffWithHunks("empty.ts", 0),
        "c.ts": diffWithHunks("c.ts", 1),
      },
      new Set(),
      {},
    );
    const stops = stackedNavStops(model);
    const emptyHeader = model.headerIndexByPath.get("empty.ts");
    expect(nextStopAfterSettledEmpty(stops, emptyHeader, 1)?.filePath).toBe("c.ts");
    expect(nextStopAfterSettledEmpty(stops, emptyHeader, -1)?.filePath).toBe("a.ts");
    expect(nextStopAfterSettledEmpty([], emptyHeader, 1)).toBeNull();
  });

  it("anchors stepping to a sidebar-selected file header when activeKey is cleared", () => {
    const files = [change("a.ts"), change("b.ts"), change("c.ts")];
    const model = buildStackedReviewModel(
      files,
      {},
      {
        "a.ts": diffWithHunks("a.ts", 2),
        "b.ts": diffWithHunks("b.ts", 1),
        "c.ts": diffWithHunks("c.ts", 2),
      },
      new Set(),
      {},
    );
    const stops = stackedNavStops(model);
    const cHeader = model.headerIndexByPath.get("c.ts");

    expect(stepStackedStop(stops, null, null, 1, cHeader)?.key).toBe(stops[3].key);
    expect(stepStackedStop(stops, null, null, -1, cHeader)?.filePath).toBe("b.ts");
  });

  it("replays queued steps once an unloaded file settles without skipping its hunks", () => {
    const files = [change("a.ts"), change("b.ts"), change("c.ts")];
    const model = buildStackedReviewModel(
      files,
      {},
      {
        "a.ts": diffWithHunks("a.ts", 1),
        "b.ts": diffWithHunks("b.ts", 2),
      },
      new Set(),
      { "c.ts": 100 },
    );
    const stops = stackedNavStops(model);
    const bHeader = model.headerIndexByPath.get("b.ts");

    // 1 queued forward step lands on b.ts's second hunk instead of skipping b.ts.
    const oneQueued = resolveSettledPending(
      stops,
      {
        filePath: "b.ts",
        direction: 1,
        visitedFiles: ["b.ts"],
        queuedSteps: [1],
      },
      bHeader,
    );
    expect(oneQueued.target?.key).toBe(stops[2].key);
    expect(oneQueued.nextPending).toBeNull();

    // 2 queued forward steps advance through b.ts h0 -> h1 -> unloaded c.ts.
    const twoQueued = resolveSettledPending(
      stops,
      {
        filePath: "b.ts",
        direction: 1,
        visitedFiles: ["b.ts"],
        queuedSteps: [1, 1],
      },
      bHeader,
    );
    expect(twoQueued.target?.kind).toBe(StackedStopKind.Unloaded);
    expect(twoQueued.target?.filePath).toBe("c.ts");
    expect(twoQueued.nextPending?.filePath).toBe("c.ts");
    expect(twoQueued.nextPending?.queuedSteps).toEqual([]);
  });
});
