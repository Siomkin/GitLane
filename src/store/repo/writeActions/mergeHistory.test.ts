import { describe, expect, it, vi, beforeEach } from "vitest";
import type { RepoGet, RepoState } from "@/store/repo/types";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      stepMergeHistory: vi.fn(),
      previewReset: vi.fn(),
    },
  };
});

import { api } from "@/lib/api";
import { createMergeHistoryActions } from "./mergeHistory";
import { beginPublishedRepoSession } from "@/store/repoRequests";

function makeState(overrides: Partial<RepoState> = {}): RepoState {
  return {
    summary: {
      path: "/repo",
      name: "repo",
      headBranch: "main",
      headOid: "a".repeat(40),
      detached: false,
      unborn: false,
      isWorktree: false,
      mainPath: null,
      workdir: "/repo",
    },
    checkoutPending: {},
    refresh: vi.fn().mockResolvedValue(true),
    ...overrides,
  } as unknown as RepoState;
}

describe("createMergeHistoryActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    beginPublishedRepoSession();
  });

  it("refreshes the repo when a clean step is applied", async () => {
    const state = makeState();
    vi.mocked(api.stepMergeHistory).mockResolvedValueOnce({ status: "applied", output: "" });
    const actions = createMergeHistoryActions((() => state) as RepoGet);

    const outcome = await actions.stepMergeHistory("b".repeat(40), "back");
    expect(outcome).toEqual({ status: "applied", output: "" });
    expect(api.stepMergeHistory).toHaveBeenCalledWith("/repo", {
      expectedBranch: "main",
      expectedHeadOid: "a".repeat(40),
      targetOid: "b".repeat(40),
      direction: "back",
    });
    expect(state.refresh).toHaveBeenCalledTimes(1);
  });

  it("returns needsConfirmation without refreshing", async () => {
    const state = makeState();
    vi.mocked(api.stepMergeHistory).mockResolvedValueOnce({
      status: "needsConfirmation",
      reason: "dirtyWorktree",
    });
    const actions = createMergeHistoryActions((() => state) as RepoGet);

    const outcome = await actions.stepMergeHistory("b".repeat(40), "back");
    expect(outcome).toEqual({ status: "needsConfirmation", reason: "dirtyWorktree" });
    expect(state.refresh).not.toHaveBeenCalled();
  });

  it("skips refresh when the repo switched mid-flight", async () => {
    let state = makeState();
    vi.mocked(api.stepMergeHistory).mockImplementationOnce(async () => {
      state = makeState({
        summary: { ...state.summary!, path: "/other" },
        refresh: state.refresh,
      });
      return { status: "applied", output: "" };
    });
    const actions = createMergeHistoryActions((() => state) as RepoGet);

    await actions.stepMergeHistory("b".repeat(40), "forward");
    expect(state.refresh).not.toHaveBeenCalled();
  });

  it("refuses to run while a checkout is pending", async () => {
    const state = makeState({
      checkoutPending: { "/repo": { kind: "branch", target: "dev", key: "dev" } },
    } as unknown as Partial<RepoState>);
    const actions = createMergeHistoryActions((() => state) as RepoGet);

    await expect(actions.stepMergeHistory("b".repeat(40), "back")).rejects.toThrow();
    expect(api.stepMergeHistory).not.toHaveBeenCalled();
  });

  it("delegates previewMergeReset to api.previewReset with hard mode", async () => {
    const state = makeState();
    const preview = {
      summary: "Reset hard",
      details: [],
      warnings: [],
      targetOid: "b".repeat(40),
      expectedSourceOid: "a".repeat(40),
      expectedState: "v2:state",
      expectedHeadBranch: "main",
      expectedHeadOid: "a".repeat(40),
    };
    vi.mocked(api.previewReset).mockResolvedValueOnce(preview);
    const actions = createMergeHistoryActions((() => state) as RepoGet);

    await expect(actions.previewMergeReset("b".repeat(40), "main")).resolves.toEqual(preview);
    expect(api.previewReset).toHaveBeenCalledWith("/repo", "b".repeat(40), "hard", "main");
  });

  it("forwards confirmedState lease when confirming a merge step", async () => {
    const state = makeState();
    vi.mocked(api.stepMergeHistory).mockResolvedValueOnce({ status: "applied", output: "" });
    const actions = createMergeHistoryActions((() => state) as RepoGet);

    await expect(actions.stepMergeHistory("b".repeat(40), "back", "v2:state")).resolves.toEqual({
      status: "applied",
      output: "",
    });
    expect(api.stepMergeHistory).toHaveBeenCalledWith("/repo", {
      expectedBranch: "main",
      expectedHeadOid: "a".repeat(40),
      targetOid: "b".repeat(40),
      direction: "back",
      confirmedState: "v2:state",
    });
    expect(state.refresh).toHaveBeenCalledTimes(1);
  });
});
