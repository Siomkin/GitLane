import { describe, expect, it } from "vitest";
import type { FileChange, WorkingChanges } from "@/lib/api";
import { COMMIT_DIFF_ROUTE } from "@/store/selection";
import {
  countWorkingPaths,
  deriveRailIdentity,
  summarizeRailDiffStats,
} from "./rightPanelRailModel";

const file = (overrides: Partial<FileChange> = {}): FileChange => ({
  path: "src/a.ts",
  status: "M",
  add: 10,
  del: 4,
  binary: false,
  ...overrides,
});

const emptyAdvanced: WorkingChanges["advanced"] = {
  submodules: [],
  lfs: { detected: false, installed: null, issues: [] },
  sparseCheckout: { enabled: false, patterns: [], truncated: false },
};

describe("countWorkingPaths", () => {
  it("counts distinct paths across staged, unstaged, and conflicted buckets", () => {
    const changes: WorkingChanges = {
      staged: [file({ path: "a.ts" }), file({ path: "b.ts" })],
      unstaged: [file({ path: "b.ts" }), file({ path: "c.ts" })],
      conflicted: [file({ path: "d.ts", status: "X" })],
      advanced: emptyAdvanced,
    };
    expect(countWorkingPaths(changes)).toBe(4);
  });

  it("returns 0 for a clean working tree", () => {
    expect(
      countWorkingPaths({ staged: [], unstaged: [], conflicted: [], advanced: emptyAdvanced }),
    ).toBe(0);
  });
});

describe("summarizeRailDiffStats", () => {
  it("sums non-binary line additions and deletions and tracks truncation", () => {
    expect(
      summarizeRailDiffStats([
        file({ path: "a.ts", add: 12, del: 3 }),
        file({ path: "img.png", add: 99, del: 99, binary: true }),
        file({ path: "big.txt", add: 50, del: 0, lineCountTruncated: true }),
      ]),
    ).toEqual({ add: 62, del: 3, truncated: true });
  });

  it("returns null for empty or binary-only file lists", () => {
    expect(summarizeRailDiffStats([])).toBeNull();
    expect(summarizeRailDiffStats([file({ binary: true, add: 10, del: 5 })])).toBeNull();
    expect(summarizeRailDiffStats([file({ add: 0, del: 0 })])).toBeNull();
  });
});

describe("deriveRailIdentity", () => {
  it("formats commit, stash, range, multi-commit, and working identities", () => {
    expect(
      deriveRailIdentity({
        routeKind: COMMIT_DIFF_ROUTE.Commit,
        selectedShortId: "4519048",
        selectedCommitCount: 1,
      }),
    ).toEqual({ label: "4519", isStash: false });

    expect(
      deriveRailIdentity({
        routeKind: COMMIT_DIFF_ROUTE.Commit,
        stashIndex: 2,
        selectedCommitCount: 1,
      }),
    ).toEqual({ label: "S#2", isStash: true });

    expect(
      deriveRailIdentity({
        routeKind: COMMIT_DIFF_ROUTE.Range,
        selectedCommitCount: 2,
      }),
    ).toEqual({ label: "2..", isStash: false });

    expect(
      deriveRailIdentity({
        routeKind: COMMIT_DIFF_ROUTE.Selection,
        selectedCommitCount: 3,
      }),
    ).toEqual({ label: "3×", isStash: false });

    expect(
      deriveRailIdentity({
        routeKind: COMMIT_DIFF_ROUTE.Working,
        selectedCommitCount: 0,
      }),
    ).toBeNull();
  });
});
