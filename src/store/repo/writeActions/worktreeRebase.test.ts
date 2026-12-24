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
  vi.resetAllMocks();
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

    await useRepo.getState().rebaseOnto("feature", "latest", {
      path: "/repo/wt-feature",
      name: "wt-feature",
      expectedSourceOid: "3333333333333333",
    });

    expect(api.rebaseOnto).toHaveBeenCalledWith(
      "/repo/main",
      "feature",
      "3333333333333333",
      "2222222222222222",
      "/repo/wt-feature",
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

  it("rejects without dispatching rebaseOnto if the active repository switches during operationStatus", async () => {
    let resolveStatus!: (value: { kind: "none"; canSkip: false; advisory: ""; conflicts: [] }) => void;
    vi.mocked(api.operationStatus).mockReturnValue(
      new Promise((resolve) => {
        resolveStatus = resolve;
      }),
    );

    const promise = useRepo.getState().rebaseOnto("feature", "latest", {
      path: "/repo/wt-feature",
      name: "wt-feature",
    });

    // Switch to a different repository while operationStatus is in flight.
    useRepo.setState({
      summary: { ...baseSummary, path: "/repo-b/main", workdir: "/repo-b/main" },
      branches: [
        mkBranch("main", "aaaaaaaaaaaaaaaa", true),
        mkBranch("latest", "bbbbbbbbbbbbbbbb"),
        mkBranch("feature", "cccccccccccccccc"),
      ],
    });
    resolveStatus({ kind: "none", canSkip: false, advisory: "", conflicts: [] });

    await expect(promise).rejects.toThrow(/Repository changed/i);
    expect(api.rebaseOnto).not.toHaveBeenCalled();
  });

  it("rejects without dispatching rebaseWorktree if the active repository switches during operationStatus", async () => {
    let resolveStatus!: (value: { kind: "none"; canSkip: false; advisory: ""; conflicts: [] }) => void;
    vi.mocked(api.operationStatus).mockReturnValue(
      new Promise((resolve) => {
        resolveStatus = resolve;
      }),
    );

    const promise = useRepo
      .getState()
      .rebaseWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest");

    useRepo.setState({
      summary: { ...baseSummary, path: "/repo-b/main", workdir: "/repo-b/main" },
      branches: [mkBranch("latest", "bbbbbbbbbbbbbbbb")],
    });
    resolveStatus({ kind: "none", canSkip: false, advisory: "", conflicts: [] });

    await expect(promise).rejects.toThrow(/Repository changed/i);
    expect(api.rebaseWorktree).not.toHaveBeenCalled();
  });

  it("passes expectedWorktreePath through IPC even if live worktrees refreshed after confirmation", async () => {
    vi.mocked(api.operationStatus).mockResolvedValue({
      kind: "none",
      canSkip: false,
      advisory: "",
      conflicts: [],
    });
    vi.mocked(api.rebaseOnto).mockResolvedValue("Rebased.");

    // Simulate the worktree list refreshing after confirmation opened so `wt-feature` is gone.
    useRepo.setState({
      worktrees: [useRepo.getState().worktrees[0]!],
    });

    await useRepo.getState().rebaseOnto("feature", "latest", {
      path: "/repo/wt-feature",
      name: "wt-feature",
    });

    expect(api.rebaseOnto).toHaveBeenCalledWith(
      "/repo/main",
      "feature",
      "3333333333333333",
      "2222222222222222",
      "/repo/wt-feature",
    );
  });

  it("sends the confirmation-time expectedSourceOid even if the branch advanced in the live store", async () => {
    vi.mocked(api.operationStatus).mockResolvedValue({
      kind: "none",
      canSkip: false,
      advisory: "",
      conflicts: [],
    });
    vi.mocked(api.rebaseOnto).mockResolvedValue("Rebased.");

    // Simulate another process committing on `feature` and the watcher refreshing branches.
    useRepo.setState({
      branches: [
        mkBranch("main", "1111111111111111", true),
        mkBranch("latest", "2222222222222222"),
        mkBranch("feature", "9999999999999999"),
      ],
    });

    await useRepo.getState().rebaseOnto("feature", "latest", {
      path: "/repo/wt-feature",
      name: "wt-feature",
      expectedSourceOid: "3333333333333333",
    });

    expect(api.rebaseOnto).toHaveBeenCalledWith(
      "/repo/main",
      "feature",
      "3333333333333333",
      "2222222222222222",
      "/repo/wt-feature",
    );
  });

  it("does not redirect to another worktree when rebaseOnto is confirmed without an expectedWorktree", async () => {
    vi.mocked(api.rebaseOnto).mockRejectedValue({
      kind: "staleLease",
      message: "Cannot rebase feature: it is checked out in the worktree at /repo/wt-feature. Refresh and try again.",
    });

    // Even though `worktrees` now lists `wt-feature` as owning `feature`, omitting
    // `expectedWorktree` preserves the confirmation-time decision so the backend
    // rejects the newly acquired ownership instead of modifying `wt-feature`.
    await expect(useRepo.getState().rebaseOnto("feature", "latest")).rejects.toMatchObject({
      kind: "staleLease",
    });

    expect(api.operationStatus).not.toHaveBeenCalled();
    expect(api.rebaseOnto).toHaveBeenCalledWith(
      "/repo/main",
      "feature",
      "3333333333333333",
      "2222222222222222",
    );
    expect(useUi.getState().worktreeConflictDialog).toBeNull();
  });

  it("rethrows without opening worktreeConflictDialog when the target worktree already had an active rebase", async () => {
    vi.mocked(api.operationStatus).mockResolvedValue({
      kind: "rebase",
      canSkip: true,
      advisory: "",
      conflicts: [{ path: "file.txt", kind: "text", deletedSide: "" }],
    });
    vi.mocked(api.rebaseWorktree).mockRejectedValue(
      new Error("Cannot rebase: an operation is already in progress in /repo/wt-detached."),
    );

    await expect(
      useRepo
        .getState()
        .rebaseWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest"),
    ).rejects.toThrow(/already in progress/);
    expect(api.operationStatus).toHaveBeenCalledTimes(1);
    expect(useUi.getState().worktreeConflictDialog).toBeNull();
  });

  it("still opens worktreeConflictDialog when pre-check operationStatus fails transiently but rebase hits a genuine conflict", async () => {
    vi.mocked(api.operationStatus)
      .mockRejectedValueOnce(new Error("ssh hiccup"))
      .mockResolvedValueOnce({
        kind: "rebase",
        canSkip: true,
        advisory: "",
        conflicts: [{ path: "file.txt", kind: "text", deletedSide: "" }],
      });
    vi.mocked(api.rebaseWorktree).mockRejectedValue({
      kind: "conflict",
      message: "CONFLICT (content): Merge conflict in file.txt",
    });

    const msg = await useRepo
      .getState()
      .rebaseWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest");

    expect(msg).toMatch(/resolve/i);
    expect(api.operationStatus).toHaveBeenCalledTimes(2);
    expect(useUi.getState().worktreeConflictDialog).toEqual({
      path: "/repo/wt-detached",
      name: "wt-detached",
    });
  });

  it("rethrows without opening worktreeConflictDialog when pre-check operationStatus fails and rebase fails with a non-conflict error", async () => {
    vi.mocked(api.operationStatus).mockRejectedValueOnce(new Error("ssh hiccup"));
    vi.mocked(api.rebaseWorktree).mockRejectedValue({
      kind: "git",
      message: "error: cannot rebase: You have unstaged changes.",
    });

    await expect(
      useRepo
        .getState()
        .rebaseWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest"),
    ).rejects.toMatchObject({ kind: "git" });
    expect(api.operationStatus).toHaveBeenCalledTimes(1);
    expect(useUi.getState().worktreeConflictDialog).toBeNull();
  });

  it("rethrows staleLease without probing post-error operationStatus or opening worktreeConflictDialog", async () => {
    vi.mocked(api.operationStatus).mockResolvedValue({
      kind: "none",
      canSkip: false,
      advisory: "",
      conflicts: [],
    });
    vi.mocked(api.rebaseWorktree).mockRejectedValue({
      kind: "staleLease",
      message: "Cannot rebase: an operation is already in progress in /repo/wt-detached. Refresh and try again.",
    });

    await expect(
      useRepo
        .getState()
        .rebaseWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest"),
    ).rejects.toMatchObject({ kind: "staleLease" });
    expect(api.operationStatus).toHaveBeenCalledTimes(1);
    expect(useUi.getState().worktreeConflictDialog).toBeNull();
  });

  it("uses captured target OIDs for rebaseOnto, rebaseWorktree, and fastForwardWorktree even when the target branch moves", async () => {
    vi.mocked(api.operationStatus).mockResolvedValue({
      kind: "none",
      canSkip: false,
      advisory: "",
      conflicts: [],
    });
    vi.mocked(api.rebaseOnto).mockResolvedValue("Rebased.");
    vi.mocked(api.rebaseWorktree).mockResolvedValue("Rebased.");
    vi.mocked(api.fastForwardWorktree).mockResolvedValue("Fast-forwarded.");

    // Target branch `latest` moved to a newer commit in the store after confirmation opened.
    useRepo.setState({
      branches: [
        mkBranch("main", "1111111111111111", true),
        mkBranch("latest", "8888888888888888"),
        mkBranch("feature", "3333333333333333"),
      ],
    });

    await useRepo.getState().rebaseOnto("feature", "latest", {
      path: "/repo/wt-feature",
      name: "wt-feature",
      expectedSourceOid: "3333333333333333",
      expectedOntoOid: "2222222222222222",
    });
    expect(api.rebaseOnto).toHaveBeenCalledWith(
      "/repo/main",
      "feature",
      "3333333333333333",
      "2222222222222222",
      "/repo/wt-feature",
    );

    await useRepo
      .getState()
      .rebaseWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest", "2222222222222222");
    expect(api.rebaseWorktree).toHaveBeenCalledWith(
      "/repo/main",
      "/repo/wt-detached",
      "4444444444444444",
      "2222222222222222",
    );

    await useRepo
      .getState()
      .fastForwardWorktree("/repo/wt-detached", "wt-detached", "4444444444444444", "latest", "2222222222222222");
    expect(api.fastForwardWorktree).toHaveBeenCalledWith(
      "/repo/main",
      "/repo/wt-detached",
      "4444444444444444",
      "2222222222222222",
    );
  });
});
