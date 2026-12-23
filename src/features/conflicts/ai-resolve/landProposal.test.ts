import { describe, expect, it, vi } from "vitest";
import type { ConflictView } from "@/lib/ui";
import { landProposal } from "./landProposal";

const target = (mode: ConflictView = "three-way") => ({
  mode,
  setFileResolution: vi.fn(),
  decide: vi.fn(),
  applyPending: vi.fn(),
  setCustomResolution: vi.fn(),
  setMode: vi.fn(),
});

const CONFLICTED = ["ctx", "<<<<<<< HEAD", "a", "=======", "b", ">>>>>>> x", "end", ""].join("\n");

describe("landProposal", () => {
  it("lands a side the agent took as that side, not custom text", () => {
    const t = target();
    landProposal(t, "f.ts", "ctx\na\nend\n", CONFLICTED);

    expect(t.decide).toHaveBeenCalledWith("f.ts", 1, "ours");
    // The agent saw git's merged text, so its one-side changes are accepted too.
    expect(t.applyPending).toHaveBeenCalledWith("f.ts");
    expect(t.setCustomResolution).not.toHaveBeenCalled();
    expect(t.setFileResolution).not.toHaveBeenCalled();
  });

  it("lands a rewritten hunk as custom text", () => {
    const t = target();
    landProposal(t, "f.ts", "ctx\nmerged\nend\n", CONFLICTED);

    expect(t.setCustomResolution).toHaveBeenCalledWith("f.ts", 1, ["merged"]);
    expect(t.decide).not.toHaveBeenCalled();
  });

  it("falls back to a whole-file resolution when the answer can't be aligned", () => {
    const t = target();
    // Reformatted context breaks alignment — attributing lines to the wrong
    // hunk would be worse than showing the rewrite as one file.
    landProposal(t, "f.ts", "different\nentirely\n", CONFLICTED);

    expect(t.setFileResolution).toHaveBeenCalledWith("f.ts", "different\nentirely\n", CONFLICTED);
    expect(t.decide).not.toHaveBeenCalled();
    expect(t.setCustomResolution).not.toHaveBeenCalled();
  });

  it("leaves Inline, which has no Result to review, but not Side by side", () => {
    const inline = target("inline");
    landProposal(inline, "f.ts", "ctx\na\nend\n", CONFLICTED);
    expect(inline.setMode).toHaveBeenCalledWith("three-way");
    const split = target("split");
    landProposal(split, "f.ts", "ctx\na\nend\n", CONFLICTED);
    expect(split.setMode).not.toHaveBeenCalled();
  });
});
