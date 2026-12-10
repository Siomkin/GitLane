import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitNode, RepoGraph } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { emptyChanges } from "@/store/repoTypes";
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
