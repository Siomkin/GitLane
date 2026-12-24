import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitNode, RepoGraph } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { emptyChanges } from "@/store/repo/types";
import { RightPanel } from "./RightPanel";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const commit = (over: Partial<CommitNode>): CommitNode => ({
  id: "c1",
  shortId: "c1",
  summary: "graph commit",
  body: "",
  authorName: "Ada",
  authorEmail: "ada@example.test",
  timestamp: 1,
  parents: [],
  lane: 0,
  row: 0,
  refs: [],
  ...over,
});

const graph: RepoGraph = {
  commits: [commit({ id: "c1", shortId: "c1", summary: "real commit" })],
  edges: [],
  laneCount: 1,
  wipLane: null,
  head: "c1",
  truncated: false,
};

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (command: string) => {
    if (command === "default_git_identity" || command === "repo_identity") return null;
    return [];
  });
  useRepo.setState({
    graph,
    stashes: [],
    selectedCommit: "c1",
    selectedCommits: ["c1"],
    commitFiles: [],
    changes: emptyChanges,
    wipSelected: false,
    repoFiles: null,
    commitTreeFiles: null,
    fileView: null,
  });
  useUi.setState({ rightTab: "details", leftTab: "history" });
});

// The commit identity/Checkout bar in the header shows only when CommitInspector
// is the body — a single selected commit on the Details tab, nothing else.
describe("RightPanel header commit bar", () => {
  it("shows the pill + Checkout for a single selected commit on Details", () => {
    render(<RightPanel />);
    expect(screen.getByRole("button", { name: "Copy SHA" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Checkout" })).toBeInTheDocument();
  });

  it("hides it on the Files tab", () => {
    useUi.setState({ rightTab: "files" });
    render(<RightPanel />);
    expect(screen.queryByRole("button", { name: "Copy SHA" })).not.toBeInTheDocument();
  });

  it("hides it for a WIP selection", () => {
    useRepo.setState({ wipSelected: true });
    render(<RightPanel />);
    expect(screen.queryByRole("button", { name: "Copy SHA" })).not.toBeInTheDocument();
  });

  it("hides it for a multi-commit selection", () => {
    useRepo.setState({ selectedCommits: ["c1", "c2"] });
    render(<RightPanel />);
    expect(screen.queryByRole("button", { name: "Copy SHA" })).not.toBeInTheDocument();
  });

  it("hides it while the Changes tab is active", () => {
    useUi.setState({ leftTab: "changes" });
    render(<RightPanel />);
    expect(screen.queryByRole("button", { name: "Copy SHA" })).not.toBeInTheDocument();
  });
});

// Issue #714: the Files tab follows the selection — a single selected commit
// keys the panel to that commit's tree; every other route keeps the worktree.
describe("RightPanel Files tab selection linkage", () => {
  const summary = { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false };

  it("keys the Files listing to the selected commit", async () => {
    invokeMock.mockImplementation(async (command: string) =>
      command === "list_commit_files"
        ? { paths: ["committed-at-c1.txt"], truncated: false }
        : command === "list_repo_files"
          ? { paths: ["worktree-file.txt"], truncated: false }
          : [],
    );
    useRepo.setState({ summary });
    useUi.setState({ rightTab: "files" });
    render(<RightPanel />);
    expect(await screen.findByText("committed-at-c1.txt")).toBeInTheDocument();
    expect(screen.queryByText("worktree-file.txt")).not.toBeInTheDocument();
    expect(invokeMock).toHaveBeenCalledWith("list_commit_files", { path: "/r", oid: "c1" });
  });

  it("keeps the worktree listing when the WIP row is selected", async () => {
    invokeMock.mockImplementation(async (command: string) =>
      command === "list_commit_files"
        ? { paths: ["committed-at-c1.txt"], truncated: false }
        : command === "list_repo_files"
          ? { paths: ["worktree-file.txt"], truncated: false }
          : [],
    );
    useRepo.setState({ summary, selectedCommit: "c1", selectedCommits: ["c1"], wipSelected: true });
    useUi.setState({ rightTab: "files" });
    render(<RightPanel />);
    expect(await screen.findByText("worktree-file.txt")).toBeInTheDocument();
    expect(screen.queryByText("committed-at-c1.txt")).not.toBeInTheDocument();
  });

  it("keeps the worktree listing when the Changes left tab is active", async () => {
    invokeMock.mockImplementation(async (command: string) =>
      command === "list_commit_files"
        ? { paths: ["committed-at-c1.txt"], truncated: false }
        : command === "list_repo_files"
          ? { paths: ["worktree-file.txt"], truncated: false }
          : [],
    );
    useRepo.setState({ summary, selectedCommit: "c1", selectedCommits: ["c1"], wipSelected: false });
    useUi.setState({ leftTab: "changes", rightTab: "files" });
    render(<RightPanel />);
    expect(await screen.findByText("worktree-file.txt")).toBeInTheDocument();
    expect(screen.queryByText("committed-at-c1.txt")).not.toBeInTheDocument();
  });
});

// Issue #692: a multi-commit selection routes by view — the accumulated range
// inspector for a pick shown as a range, the merged union otherwise.
describe("RightPanel range view routing", () => {
  const rangeGraph: RepoGraph = {
    commits: [
      commit({ id: "c2", shortId: "bbb222", summary: "middle commit", parents: ["c1"], row: 1 }),
      commit({ id: "c1", shortId: "aaa111", summary: "oldest commit", row: 2 }),
    ],
    edges: [],
    laneCount: 1,
    wipLane: null,
    head: "c2",
    truncated: false,
  };
  const picked = {
    selectedCommit: "c2",
    selectedCommits: ["c2", "c1"],
    selectionDiff: { commits: ["c2", "c1"], files: [], loading: false, error: null },
  };

  it("shows the range inspector for a two-commit selection in range mode", () => {
    invokeMock.mockImplementation(async (command: string) =>
      command === "compare_refs"
        ? { files: [], add: 0, del: 0, ahead: 2, behind: 0 }
        : null,
    );
    useRepo.setState({ graph: rangeGraph, ...picked });
    useUi.setState({ selectionView: "range" });
    render(<RightPanel />);

    expect(screen.getByText("aaa111…bbb222")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Swap direction" })).toBeInTheDocument();
    // The commit identity bar belongs to the single-commit inspector only.
    expect(screen.queryByRole("button", { name: "Copy SHA" })).not.toBeInTheDocument();
  });

  it("keeps the merged inspector when selectionView is merged (default)", () => {
    useRepo.setState({ graph: rangeGraph, ...picked });
    useUi.setState({ selectionView: "merged" });
    render(<RightPanel />);

    expect(screen.getByText("2 commits selected")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Swap direction" })).not.toBeInTheDocument();
  });

  it("falls back to the merged inspector without a stale Range toggle when the range can't resolve", () => {
    // Graph trimmed away — no endpoints, so the route folds back to Selection
    // and hides the Range toggle rather than showing Range as pressed.
    useRepo.setState({ graph: null, ...picked });
    useUi.setState({ selectionView: "range" });
    render(<RightPanel />);

    expect(screen.getByText("2 commits selected")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Range" })).not.toBeInTheDocument();
  });
});
