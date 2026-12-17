import { describe, expect, it } from "vitest";
import type { RepoSummary, WorktreeInfo } from "@/lib/api";
import {
  EMPTY_DETACHED_WORKTREES,
  buildDetachedWorktreesByOid,
} from "./useDetachedWorktrees";

function makeSummary(path = "/repos/demo"): RepoSummary {
  return {
    path,
    workdir: path,
    headBranch: "main",
    headOid: "aaa1111",
    detached: false,
    unborn: false,
    isWorktree: false,
  };
}

function makeWorktree(overrides: Partial<WorktreeInfo> = {}): WorktreeInfo {
  return {
    name: "wt",
    path: "/repos/wt",
    head: "bbb2222",
    branch: null,
    isMain: false,
    locked: false,
    prunable: false,
    bare: false,
    ...overrides,
  };
}

describe("buildDetachedWorktreesByOid", () => {
  it("returns an empty map for an empty worktree list and exposes a frozen empty array", () => {
    expect(buildDetachedWorktreesByOid([], makeSummary(), []).size).toBe(0);
    expect(EMPTY_DETACHED_WORKTREES).toEqual([]);
    expect(Object.isFrozen(EMPTY_DETACHED_WORKTREES)).toBe(true);
  });

  it("excludes active, bare, prunable, branch-checked-out, and headless worktrees", () => {
    const summary = makeSummary("/repos/active");
    const worktrees: WorktreeInfo[] = [
      makeWorktree({ name: "active", path: "/repos/active", head: "c1", isMain: true }),
      makeWorktree({ name: "bare", path: "/repos/bare", head: "c1", bare: true }),
      makeWorktree({ name: "prunable", path: "/repos/prunable", head: "c1", prunable: true }),
      makeWorktree({ name: "on-branch", path: "/repos/on-branch", head: "c1", branch: "feat" }),
      makeWorktree({ name: "unborn", path: "/repos/unborn", head: null }),
      makeWorktree({ name: "detached-ok", path: "/repos/detached-ok", head: "c2" }),
    ];

    const byOid = buildDetachedWorktreesByOid(worktrees, summary, []);

    expect(byOid.has("c1")).toBe(false);
    expect(byOid.get("c2")).toEqual([
      { name: "detached-ok", path: "/repos/detached-ok", headOid: "c2", isMain: false, dirty: false },
    ]);
  });

  it("groups multiple detached worktrees on the same commit, resolves colliding names, and flags dirty entries", () => {
    const summary = makeSummary("/repos/main");
    const worktrees: WorktreeInfo[] = [
      makeWorktree({ name: "main", path: "/repos/main", head: "c0", branch: "main", isMain: true }),
      makeWorktree({ name: "repo", path: "/agents/w1/repo", head: "c1" }),
      makeWorktree({ name: "repo", path: "/agents/w2/repo", head: "c1" }),
      makeWorktree({ name: "scratch", path: "/repos/scratch", head: "c2", isMain: true }),
    ];

    const byOid = buildDetachedWorktreesByOid(worktrees, summary, ["/agents/w2/repo"]);

    expect(byOid.get("c1")).toEqual([
      { name: "w1/repo", path: "/agents/w1/repo", headOid: "c1", isMain: false, dirty: false },
      { name: "w2/repo", path: "/agents/w2/repo", headOid: "c1", isMain: false, dirty: true },
    ]);
    expect(byOid.get("c2")).toEqual([
      { name: "scratch", path: "/repos/scratch", headOid: "c2", isMain: true, dirty: false },
    ]);
  });
});
