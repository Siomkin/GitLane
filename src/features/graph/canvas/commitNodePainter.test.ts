import { describe, expect, it } from "vitest";
import {
  KNOWN_COMMIT_AGENTS,
  type CommitCoAuthor,
  type CommitNodeIdentity,
} from "@/lib/commitAgents";
import { drawCommitNode, type CommitNodeBadge } from "./commitNodePainter";

function fakeContext() {
  const calls: Array<{
    name: string;
    args: unknown[];
    fillStyle: string | CanvasGradient | CanvasPattern;
    strokeStyle: string | CanvasGradient | CanvasPattern;
    lineWidth: number;
  }> = [];
  const call =
    (name: string) =>
    (...args: unknown[]) =>
      // Snapshot the styles as of the call: the painter mutates them per shape.
      calls.push({
        name,
        args,
        fillStyle: ctx.fillStyle,
        strokeStyle: ctx.strokeStyle,
        lineWidth: ctx.lineWidth,
      });
  const ctx = {
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
    beginPath: call("beginPath"),
    arc: call("arc"),
    fill: call("fill"),
    stroke: call("stroke"),
    save: call("save"),
    restore: call("restore"),
    clip: call("clip"),
    fillRect: call("fillRect"),
    drawImage: call("drawImage"),
    fillText: call("fillText"),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

const baseOptions = {
  x: 10,
  y: 20,
  outerRadius: 5,
  avatarRadius: 9,
  color: "#5b8def",
  surface: "#16181d",
  nodeStroke: "#15171c",
  headRing: "#e8ebf2",
  selectedRing: "#2f9e7e",
  nodeAlpha: 1,
  selected: false,
  merge: false,
  head: false,
  badge: null,
};

const human: CommitNodeIdentity = {
  kind: "human",
  initials: "AS",
  color: "#db4d8a",
  coAuthors: [],
};

function coAuthor(overrides: Partial<CommitCoAuthor> = {}): CommitCoAuthor {
  return {
    name: "Jonas Deri",
    email: "jonas@example.com",
    initials: "JD",
    color: "#e0843b",
    agent: null,
    ...overrides,
  };
}

describe("drawCommitNode", () => {
  it("keeps the preference-off path on the classic dot painter", () => {
    const { ctx, calls } = fakeContext();
    drawCommitNode({ ...baseOptions, ctx, identity: null, agentImage: null });

    expect(calls.filter((call) => call.name === "arc")[0]?.args[2]).toBe(5);
    expect(calls.some((call) => call.name === "drawImage")).toBe(false);
    expect(calls.some((call) => call.name === "fillText")).toBe(false);
    expect(calls.some((call) => call.name === "clip")).toBe(false);
  });

  it("paints the ringed identity avatar for a human author", () => {
    const { ctx, calls } = fakeContext();
    drawCommitNode({ ...baseOptions, ctx, identity: human, agentImage: null });

    // Lane ring → surface gap → identity fill, outermost first.
    const radii = calls
      .filter((call) => call.name === "arc")
      .map((call) => Number((call.args[2] as number).toFixed(2)));
    expect(radii).toEqual([11.2, 10.2, 9]);
    expect(calls.find((call) => call.name === "fillText")?.args[0]).toBe("AS");
    expect(calls.some((call) => call.name === "drawImage")).toBe(false);
  });

  it("clips and draws a ready bundled agent image", () => {
    const { ctx, calls } = fakeContext();
    const image = {} as HTMLImageElement;
    drawCommitNode({
      ...baseOptions,
      ctx,
      identity: { kind: "agent", agent: KNOWN_COMMIT_AGENTS[0], coAuthors: [] },
      agentImage: image,
    });

    expect(calls.some((call) => call.name === "clip")).toBe(true);
    expect(calls.some((call) => call.name === "fillRect")).toBe(false);
    expect(calls.find((call) => call.name === "drawImage")?.args[0]).toBe(image);
  });

  it("falls back to the classic dot while an agent image is unavailable", () => {
    const { ctx, calls } = fakeContext();
    drawCommitNode({
      ...baseOptions,
      ctx,
      identity: { kind: "agent", agent: KNOWN_COMMIT_AGENTS[0], coAuthors: [] },
      agentImage: null,
    });

    expect(calls.filter((call) => call.name === "arc")[0]?.args[2]).toBe(5);
    expect(calls.some((call) => call.name === "drawImage")).toBe(false);
  });

  it("draws a single co-author as a mini identity badge", () => {
    const { ctx, calls } = fakeContext();
    const badge: CommitNodeBadge = {
      count: 1,
      initials: "JD",
      color: "#e0843b",
      image: null,
    };
    drawCommitNode({
      ...baseOptions,
      ctx,
      identity: { ...human, coAuthors: [coAuthor()] },
      agentImage: null,
      badge,
    });

    const texts = calls.filter((call) => call.name === "fillText").map((call) => call.args[0]);
    expect(texts).toEqual(["AS", "JD"]);
  });

  it("collapses several co-authors into a +N badge", () => {
    const { ctx, calls } = fakeContext();
    const badge: CommitNodeBadge = {
      count: 3,
      initials: "JD",
      color: "#e0843b",
      image: null,
    };
    drawCommitNode({
      ...baseOptions,
      ctx,
      identity: human,
      agentImage: null,
      badge,
    });

    const texts = calls.filter((call) => call.name === "fillText").map((call) => call.args[0]);
    expect(texts).toEqual(["AS", "+3"]);
  });

  it("never badges the classic dot", () => {
    const { ctx, calls } = fakeContext();
    drawCommitNode({
      ...baseOptions,
      ctx,
      identity: null,
      agentImage: null,
      badge: { count: 2, initials: "JD", color: "#e0843b", image: null },
    });
    expect(calls.some((call) => call.name === "fillText")).toBe(false);
  });

  it("paints a merge as a compact hollow junction ring in the lane colour", () => {
    const { ctx, calls } = fakeContext();
    drawCommitNode({ ...baseOptions, ctx, identity: null, agentImage: null, merge: true });

    const arcs = calls.filter((call) => call.name === "arc");
    expect(arcs).toHaveLength(1);
    expect(arcs[0]?.args[2]).toBe(4);
    const fill = calls.find((call) => call.name === "fill");
    expect(fill?.fillStyle).toBe("#16181d");
    const stroke = calls.find((call) => call.name === "stroke");
    expect(stroke?.strokeStyle).toBe("#5b8def");
    expect(stroke?.lineWidth).toBe(1.8);
    expect(calls.some((call) => call.name === "fillText")).toBe(false);
    expect(calls.some((call) => call.name === "drawImage")).toBe(false);
  });

  it("keeps a merge a hollow ring even when an author identity and badge are passed", () => {
    const { ctx, calls } = fakeContext();
    drawCommitNode({
      ...baseOptions,
      ctx,
      identity: human,
      agentImage: null,
      badge: { count: 2, initials: "JD", color: "#e0843b", image: null },
      merge: true,
    });

    const arcs = calls.filter((call) => call.name === "arc");
    expect(arcs).toHaveLength(1);
    expect(arcs[0]?.args[2]).toBe(4);
    expect(calls.some((call) => call.name === "fillText")).toBe(false);
    expect(calls.some((call) => call.name === "drawImage")).toBe(false);
  });

  it("scales a selected merge ring and hugs it with the selection halo regardless of icons", () => {
    const { ctx, calls } = fakeContext();
    drawCommitNode({
      ...baseOptions,
      ctx,
      identity: human,
      agentImage: null,
      merge: true,
      selected: true,
    });

    const arcs = calls.filter((call) => call.name === "arc");
    const strokes = calls.filter((call) => call.name === "stroke");
    // Selection halo (4.5 + 3.5 = 8) first, then the hollow merge ring (4.5).
    expect(arcs.map((call) => call.args[2])).toEqual([8, 4.5]);
    expect(strokes.map((call) => [call.strokeStyle, call.lineWidth])).toEqual([
      ["#2f9e7e", 2],
      ["#5b8def", 2],
    ]);
  });

  it("keeps the checked-out HEAD ring outside the hollow merge ring", () => {
    const { ctx, calls } = fakeContext();
    drawCommitNode({
      ...baseOptions,
      ctx,
      identity: null,
      agentImage: null,
      merge: true,
      head: true,
    });

    const arcs = calls.filter((call) => call.name === "arc");
    const strokes = calls.filter((call) => call.name === "stroke");
    expect(arcs.map((call) => call.args[2])).toEqual([4, 6.5]);
    expect(strokes.map((call) => [call.strokeStyle, call.lineWidth])).toEqual([
      ["#5b8def", 1.8],
      ["#e8ebf2", 1.6],
    ]);
  });

  it("scales the hollow merge ring up slightly at comfortable density", () => {
    const { ctx, calls } = fakeContext();
    drawCommitNode({
      ...baseOptions,
      avatarRadius: 13,
      ctx,
      identity: null,
      agentImage: null,
      merge: true,
    });

    const arcs = calls.filter((call) => call.name === "arc");
    const stroke = calls.find((call) => call.name === "stroke");
    expect(arcs.map((call) => call.args[2])).toEqual([4.5]);
    expect(stroke?.lineWidth).toBe(2);
  });

  it("clips and draws a ready human procedural avatar over the identity disc without initials", () => {
    const { ctx, calls } = fakeContext();
    const image = {} as HTMLImageElement;
    drawCommitNode({
      ...baseOptions,
      ctx,
      identity: human,
      agentImage: null,
      humanImage: image,
    });

    expect(calls.some((call) => call.name === "clip")).toBe(true);
    const drawCall = calls.find((call) => call.name === "drawImage");
    expect(drawCall?.args).toEqual([image, 1, 11, 18, 18]);
    expect(calls.some((call) => call.name === "fillText")).toBe(false);
  });

  it("clips a single full-bleed human co-author badge to the full badge radius", () => {
    const { ctx, calls } = fakeContext();
    const badgeImg = {} as HTMLImageElement;
    const badge: CommitNodeBadge = {
      count: 1,
      initials: "JD",
      color: "#e0843b",
      image: badgeImg,
      fullBleed: true,
    };
    drawCommitNode({
      ...baseOptions,
      ctx,
      identity: human,
      agentImage: null,
      badge,
    });

    const drawCall = calls.find((call) => call.name === "drawImage");
    expect(drawCall?.args[0]).toBe(badgeImg);
    // avatarRadius = 9 → badgeRadius = 5.4 → full-bleed width/height = 10.8
    expect(Number((drawCall?.args[3] as number).toFixed(2))).toBe(10.8);
    expect(calls.filter((call) => call.name === "fillText").map((c) => c.args[0])).toEqual(["AS"]);
  });
});
