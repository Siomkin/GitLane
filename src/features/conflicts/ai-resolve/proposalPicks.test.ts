import { describe, expect, it } from "vitest";

import { alignProposal } from "./proposalPicks";

const ONE = ["head", "<<<<<<< HEAD", "a1", "a2", "=======", "b1", ">>>>>>> x", "tail", ""].join("\n");

/** Each hunk's verdict by region index, or null when nothing aligned. */
const verdicts = (conflicted: string, proposal: string) => {
  const hunks = alignProposal(conflicted, proposal);
  return hunks && Object.fromEntries(hunks.map((h) => [h.idx, h.verdict]));
};

describe("proposal alignment", () => {
  it("recognizes a side taken wholesale, both, a rewrite, and a drop", () => {
    expect(verdicts(ONE, "head\nb1\ntail\n")).toEqual({ 1: "theirs" });
    expect(verdicts(ONE, "head\na1\na2\ntail\n")).toEqual({ 1: "ours" });
    expect(verdicts(ONE, "head\na1\na2\nb1\ntail\n")).toEqual({ 1: "both" });
    expect(verdicts(ONE, "head\nmerged\ntail\n")).toEqual({ 1: "rewrote" });
    expect(verdicts(ONE, "head\ntail\n")).toEqual({ 1: "dropped" });
  });

  it("fails closed when the text around the conflicts changed", () => {
    // Reformatted context breaks the anchoring.
    expect(verdicts(ONE, "HEAD\nb1\ntail\n")).toBeNull();
    // Content added outside the conflict.
    expect(verdicts(ONE, "extra\nhead\nb1\ntail\n")).toBeNull();
    expect(verdicts(ONE, "head\nb1\ntail\nextra\n")).toBeNull();
  });

  it("maps every hunk of a multi-conflict file", () => {
    const two = [
      "top",
      "<<<<<<< HEAD",
      "a1",
      "=======",
      "b1",
      ">>>>>>> x",
      "mid",
      "<<<<<<< HEAD",
      "a2",
      "=======",
      "b2",
      ">>>>>>> x",
      "end",
      "",
    ].join("\n");

    expect(verdicts(two, "top\na1\nmid\nb2\nend\n")).toEqual({ 1: "ours", 3: "theirs" });
    expect(verdicts(two, "top\nnew\nmid\nb2\nend\n")).toEqual({ 1: "rewrote", 3: "theirs" });
  });

  it("carries the lines on both sides and the agent's", () => {
    expect(alignProposal(ONE, "head\nb1\ntail\n")).toEqual([
      { idx: 1, ours: ["a1", "a2"], theirs: ["b1"], ai: ["b1"], verdict: "theirs" },
    ]);
  });
});
