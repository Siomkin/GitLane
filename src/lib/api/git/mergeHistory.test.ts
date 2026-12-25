import { api } from "@/lib/api";
import type { MergeHistoryStepRequest } from "@/lib/api/git/types/mergeHistory";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { branchesApi } from "./branches";

vi.mock("@/lib/api/invoke", () => ({
  invoke: vi.fn(),
}));

import { invoke } from "@/lib/api/invoke";
const mockedInvoke = vi.mocked(invoke);

describe("mergeHistory API wrappers", () => {
  beforeEach(() => {
    mockedInvoke.mockReset();
  });

  it("listMergeHistory parses valid responses and passes limit", async () => {
    const payload = {
      branch: "main",
      headOid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      steps: [
        {
          beforeOid: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          afterOid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          beforeShort: "bbbbbbb",
          afterShort: "aaaaaaa",
          source: "feature",
          kind: "mergeCommit",
          status: "active",
          timestamp: 1700000000,
          beforeAvailable: true,
          afterAvailable: true,
        },
      ],
      backIndex: 0,
      forwardIndex: null,
      forwardBlockedByGc: false,
      backRequiresConfirm: false,
      truncated: false,
    };
    mockedInvoke.mockResolvedValueOnce(payload);

    const result = await branchesApi.listMergeHistory("/repo", 50);
    expect(mockedInvoke).toHaveBeenCalledWith("list_merge_history", { path: "/repo", limit: 50 });
    expect(result).toEqual(payload);
    expect(api.listMergeHistory).toBe(branchesApi.listMergeHistory);
  });

  it("stepMergeHistory rejects malformed request fields and parses outcome", async () => {
    mockedInvoke.mockResolvedValueOnce({ status: "needsConfirmation", reason: "dirtyWorktree" });
    const req: MergeHistoryStepRequest = {
      expectedBranch: "main",
      expectedHeadOid: "a".repeat(40),
      targetOid: "b".repeat(40),
      direction: "back",
    };

    const result = await branchesApi.stepMergeHistory("/repo", req);
    expect(mockedInvoke).toHaveBeenCalledWith("step_merge_history", { path: "/repo", request: req });
    expect(result).toEqual({ status: "needsConfirmation", reason: "dirtyWorktree" });

    await expect(
      branchesApi.stepMergeHistory("/repo", { ...req, extra: true } as unknown as MergeHistoryStepRequest),
    ).rejects.toThrow();

    mockedInvoke.mockResolvedValueOnce({ status: "applied", output: "" });
    const confirmedReq: MergeHistoryStepRequest = { ...req, confirmedState: "v2:lease" };
    await expect(branchesApi.stepMergeHistory("/repo", confirmedReq)).resolves.toEqual({
      status: "applied",
      output: "",
    });
    expect(mockedInvoke).toHaveBeenLastCalledWith("step_merge_history", {
      path: "/repo",
      request: confirmedReq,
    });

    await expect(
      branchesApi.stepMergeHistory("/repo", { ...req, confirmedState: "" }),
    ).rejects.toThrow();
  });
});
