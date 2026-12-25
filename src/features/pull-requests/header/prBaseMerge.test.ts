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
const pr = { branch: "feat", headOid: "f1", base: "main" };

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

  it("is null when either side is missing", () => {
    expect(prBaseMerge(pr, [localMain, originMain], "origin")).toBeNull();
    expect(prBaseMerge(pr, [head], "origin")).toBeNull();
  });

  it("is null unless the local branch is at the PR's head", () => {
    const at = (headOid: string, branchName = "feat") =>
      prBaseMerge({ branch: branchName, headOid, base: "main" }, [head, localMain, originMain], "origin");
    // A fork's branch sharing the name, or a local branch behind the pushed PR.
    expect(at("other")).toBeNull();
    expect(at("other", "main")).toBeNull();
    expect(at("")).toBeNull();
  });

  it("accepts the abbreviated head Bitbucket reports", () => {
    const full = "0123456789abcdef0123456789abcdef01234567";
    const local = branch(BranchKind.Local, "feat", full);
    expect(prBaseMerge({ ...pr, headOid: full.slice(0, 12) }, [local, originMain], "origin")?.headOid).toBe(full);
  });
});
