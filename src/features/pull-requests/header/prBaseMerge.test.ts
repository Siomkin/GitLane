import { describe, expect, it } from "vitest";
import { BranchKind, type BranchInfo } from "@/lib/api";
import { prBaseMerge } from "./prBaseMerge";

const branch = (kind: BranchKind, name: string, target: string): BranchInfo => ({
  name,
  kind,
  target,
  isHead: false,
  upstream: null,
  remote: kind === BranchKind.Remote ? "origin" : null,
});
const head = branch(BranchKind.Local, "feat", "f1");
const localMain = branch(BranchKind.Local, "main", "old");
const originMain = branch(BranchKind.Remote, "origin/main", "new");
const pr = { branch: "feat", base: "main" };

describe("prBaseMerge", () => {
  it("prefers the PR remote's base over a local branch of that name", () => {
    expect(prBaseMerge(pr, [head, localMain, originMain], "origin")).toEqual({
      base: "origin/main",
      baseOid: "new",
      headOid: "f1",
    });
  });

  it("falls back to the local base", () => {
    expect(prBaseMerge(pr, [head, localMain], "origin")?.base).toBe("main");
    expect(prBaseMerge(pr, [head, localMain, originMain], null)?.base).toBe("main");
  });

  it("is null when either side is missing, or a fork's branch is named like the base", () => {
    expect(prBaseMerge(pr, [localMain, originMain], "origin")).toBeNull();
    expect(prBaseMerge(pr, [head], "origin")).toBeNull();
    expect(prBaseMerge({ branch: "main", base: "main" }, [localMain, originMain], "origin")).toBeNull();
  });
});
