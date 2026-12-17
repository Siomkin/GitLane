import { beforeEach, describe, expect, it, vi } from "vitest";
import { BranchKind, api, type BranchInfo, type RepoSummary } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      rebaseWorktree: vi.fn(),
      fastForwardWorktree: vi.fn(),
      rebaseOnto: vi.fn(),
      operationStatus: vi.fn(),
    },
  };
});

const refreshMock = vi.fn().mockResolvedValue(true);

const baseSummary: RepoSummary = {
  path: "/repo/main",
  workdir: "/repo/main",
  headBranch: "main",
  headOid: "1111111111111111",
  detached: false,
  unborn: false,
  isWorktree: false,
};

const mkBranch = (name: string, target: string, isHead = false): BranchInfo => ({
  name,
  kind: BranchKind.Local,
  target,
  isHead,
  upstream: null,
  remote: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  refreshMock.mockResolvedValue(true);
  useUi.setState({ worktreeConflictDialog: null });
  useRepo.setState({
    summary: baseSummary,
    operation: null,
    refresh: refreshMock,
    branches: [
      mkBranch("main", "1111111111111111", true),
      mkBranch("latest", "2222222222222222"),
      mkBranch("feature", "3333333333333333"),
    ],
    worktrees: [
      {
        name: "main",
        path: "/repo/main",
        branch: "main",
        head: "1111111111111111",
        isMain: true,
        bare: false,
        prunable: false,
        locked: false,
      },
      {
        name: "wt-feature",
        path: "/repo/wt-feature",
        branch: "feature",
        head: "3333333333333333",
        isMain: false,
        bare: false,
        prunable: false,
        locked: false,
      },
      {
        name: "wt-detached",
        path: "/repo/wt-detached",
        branch: null,
        head: "4444444444444444",
        isMain: false,
        bare: false,
        prunable: false,
        locked: false,
      },
    ],
  });
});

describe("worktree rebase and fast-forward store actions", () => {
  it("rebases another detached worktree cleanly and refreshes the active tab", async () => {
    vi.mocked(api.operationStatus).mockResolvedValue({
      kind: "none",
      canSkip: false,
      advisory: "",
      conflicts: [],
    });
    vi.mocked(api.rebaseWorktree).mockResolvedValue("Successfully rebased.");

    await useRepo
      .getState()
      .rebaseWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest");

    expect(api.rebaseWorktree).toHaveBeenCalledWith(
      "/repo/main",
      "/repo/wt-detached",
      "4444444444444444",
      "2222222222222222",
    );
    expect(refreshMock).toHaveBeenCalled();
    expect(useUi.getState().worktreeConflictDialog).toBeNull();
  });

  it("opens worktreeConflictDialog when rebasing another detached worktree pauses on conflicts", async () => {
    vi.mocked(api.operationStatus)
      .mockResolvedValueOnce({ kind: "none", canSkip: false, advisory: "", conflicts: [] })
      .mockResolvedValueOnce({
        kind: "rebase",
        canSkip: true,
        advisory: "",
        conflicts: [{ path: "file.txt", kind: "text", deletedSide: "" }],
      });
    vi.mocked(api.rebaseWorktree).mockRejectedValue(new Error("CONFLICT (content)"));

    const msg = await useRepo
      .getState()
      .rebaseWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest");

    expect(msg).toMatch(/resolve/i);
    expect(refreshMock).toHaveBeenCalled();
    expect(useUi.getState().worktreeConflictDialog).toEqual({
      path: "/repo/wt-detached",
      name: "wt-detached",
    });
  });

  it("rethrows genuine non-conflict errors when rebasing another worktree", async () => {
    vi.mocked(api.operationStatus).mockResolvedValue({
      kind: "none",
      canSkip: false,
      advisory: "",
      conflicts: [],
    });
    vi.mocked(api.rebaseWorktree).mockRejectedValue(
      new Error("error: cannot rebase: You have unstaged changes."),
    );

    await expect(
      useRepo
        .getState()
        .rebaseWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest"),
    ).rejects.toThrow(/unstaged changes/);
    expect(useUi.getState().worktreeConflictDialog).toBeNull();
  });

  it("routes active detached worktree rebase conflicts through runMaybeConflict without opening the cross-worktree dialog", async () => {
    useRepo.setState({
      summary: {
        ...baseSummary,
        path: "/repo/wt-detached",
        workdir: "/repo/wt-detached",
        headBranch: null,
        headOid: "4444444444444444",
        detached: true,
        isWorktree: true,
      },
      refresh: async () => {
        useRepo.setState({
          operation: {
            kind: "rebase",
            canSkip: true,
            files: [],
          },
        });
        return true;
      },
    });
    vi.mocked(api.rebaseWorktree).mockRejectedValue(new Error("CONFLICT (content)"));

    const msg = await useRepo
      .getState()
      .rebaseWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest");

    expect(msg).toMatch(/resolve/i);
    expect(useUi.getState().worktreeConflictDialog).toBeNull();
  });

  it("opens worktreeConflictDialog when rebasing a branch checked out in another worktree hits conflicts", async () => {
    vi.mocked(api.operationStatus)
      .mockResolvedValueOnce({ kind: "none", canSkip: false, advisory: "", conflicts: [] })
      .mockResolvedValueOnce({
        kind: "rebase",
        canSkip: true,
        advisory: "",
        conflicts: [{ path: "file.txt", kind: "text", deletedSide: "" }],
      });
    vi.mocked(api.rebaseOnto).mockRejectedValue(new Error("CONFLICT (content)"));

    await useRepo.getState().rebaseOnto("feature", "latest");

    expect(api.rebaseOnto).toHaveBeenCalledWith(
      "/repo/main",
      "feature",
      "3333333333333333",
      "2222222222222222",
    );
    expect(useUi.getState().worktreeConflictDialog).toEqual({
      path: "/repo/wt-feature",
      name: "wt-feature",
    });
  });

  it("fast-forwards a detached worktree and refreshes", async () => {
    vi.mocked(api.fastForwardWorktree).mockResolvedValue("Fast-forwarded.");

    await useRepo
      .getState()
      .fastForwardWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest");

    expect(api.fastForwardWorktree).toHaveBeenCalledWith(
      "/repo/main",
      "/repo/wt-detached",
      "4444444444444444",
      "2222222222222222",
    );
    expect(refreshMock).toHaveBeenCalled();
  });
});
