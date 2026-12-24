import { describe, expect, it } from "vitest";
import type { CommitNode } from "@/lib/api";
import { ChangeSource } from "@/store/repo/types";
import { COMMIT_DIFF_ROUTE, type CommitDiffRoute } from "@/store/selection";
import { reviewSideLabels } from "./reviewSideLabels";

const node = (id: string, parents: string[]) => ({ id, parents }) as CommitNode;
const graph = {
  commits: [node("merge00000", ["first00000", "second0000"]), node("root000000", [])],
};
const commit = (oid: string): CommitDiffRoute => ({ kind: COMMIT_DIFF_ROUTE.Commit, oid });
const labels = (over: Partial<Parameters<typeof reviewSideLabels>[0]>) =>
  reviewSideLabels({
    source: ChangeSource.Commit,
    route: commit("merge00000"),
    headOid: "head000000",
    graph,
    inspectParentIndex: 0,
    ...over,
  });

describe("reviewSideLabels", () => {
  it("names a working-tree file by its own source while a commit is selected", () => {
    expect(labels({ source: ChangeSource.Unstaged })).toEqual([{ title: "Index" }, { title: "Working tree" }]);
    expect(labels({ source: ChangeSource.Staged })).toEqual([
      { title: "HEAD", subtitle: "head000" },
      { title: "Staged" },
    ]);
    expect(labels({ source: ChangeSource.Staged, headOid: null })[0].subtitle).toBeUndefined();
  });

  it("follows the inspected parent of a merge commit", () => {
    expect(labels({})).toEqual([
      { title: "Parent", subtitle: "first00" },
      { title: "Commit", subtitle: "merge00" },
    ]);
    expect(labels({ inspectParentIndex: 1 })[0].subtitle).toBe("second0");
    expect(labels({ inspectParentIndex: 7 })[0].subtitle).toBe("first00");
  });

  it("covers a root commit and a commit outside the loaded graph", () => {
    expect(labels({ route: commit("root000000") })[0]).toEqual({ title: "Empty tree" });
    expect(labels({ route: commit("unknown000") })[0]).toEqual({ title: "Parent", subtitle: undefined });
    expect(labels({ graph: null })[0].title).toBe("Parent");
  });

  it("names ranges, selections and comparisons with the working tree", () => {
    expect(labels({ route: { kind: COMMIT_DIFF_ROUTE.Range, base: "base000000", head: "tip0000000" } })).toEqual([
      { title: "base000" },
      { title: "tip0000" },
    ]);
    expect(labels({ route: { kind: COMMIT_DIFF_ROUTE.Selection, commits: ["a", "b", "c"] } })).toEqual([
      { title: "Before selection" },
      { title: "3 commits" },
    ]);
    expect(labels({ route: { kind: COMMIT_DIFF_ROUTE.WorkingUnion, base: "base000000" } })).toEqual([
      { title: "base000" },
      { title: "Working tree" },
    ]);
    expect(labels({ route: { kind: COMMIT_DIFF_ROUTE.Working, staged: false } })[0].title).toBe("Index");
  });
});
