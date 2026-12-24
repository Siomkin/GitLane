import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitNode, FileChange, RepoGraph } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { useUi, fileMenuOf, FileMenuKind } from "@/store/ui";
import { FileListSort, FileListView } from "@/lib/ui";
import { summary } from "@/test/repoFixtures";
import { MergedSelectionInspector } from "./MergedSelectionInspector";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const commit = (over: Partial<CommitNode>): CommitNode => ({
  id: "c",
  shortId: "c",
  summary: "",
  body: "",
  authorName: "Ada",
  authorEmail: "",
  timestamp: 0,
  parents: [],
  lane: 0,
  row: 0,
  refs: [],
  ...over,
});

const graph: RepoGraph = {
  commits: [
    commit({ id: "c3", shortId: "abc3", summary: "third commit", timestamp: 30 }),
    commit({ id: "c2", shortId: "abc2", summary: "second commit", timestamp: 20 }),
    commit({ id: "c1", shortId: "abc1", summary: "first commit", timestamp: 10 }),
  ],
  edges: [],
  laneCount: 1,
  wipLane: null,
  head: "c3",
  truncated: false,
};

const file = (path: string, status: FileChange["status"]): FileChange => ({
  path,
  status,
  add: 1,
  del: 0,
  binary: false,
});

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({ path: "src/app.ts", status: "M", hunks: [], binary: false, truncated: false, add: 1, del: 0 });
  useRepo.setState({ summary, graph, selectedFile: null, fileView: null, compare: null, fileHistory: null, operation: null });
  useUi.setState({
    menu: null,
    leftTab: "history",
    stackedReview: null,
    changesAll: false,
    fileListView: FileListView.Path,
    fileListSort: FileListSort.Path,
    selectionView: "merged",
  });
});

describe("MergedSelectionInspector", () => {
  it("renders the count header, commit list and merged file list", () => {
    useRepo.setState({
      selectedCommits: ["c3", "c2", "c1"],
      selectionDiff: {
        commits: ["c3", "c2", "c1"],
        files: [file("src/app.ts", "M"), file("src/new.ts", "A")],
        loading: false,
        error: null,
      },
    });

    render(<MergedSelectionInspector />);

    expect(screen.getByText("3 commits selected")).toBeInTheDocument();
    expect(screen.getByText("Viewing merged diff of 3 commits")).toBeInTheDocument();
    // The selected commits are listed (newest first).
    expect(screen.getByText("third commit")).toBeInTheDocument();
    expect(screen.getByText("first commit")).toBeInTheDocument();
    // The aggregated file list and review entry are present.
    expect(screen.getByText("app.ts")).toBeInTheDocument();
    expect(screen.getByText("review all →")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Display options: List" })).toBeInTheDocument();
  });

  it("uses the display options popover to sort by Name and switch to Tree view", async () => {
    const user = userEvent.setup();
    useRepo.setState({
      selectedCommits: ["c3", "c2", "c1"],
      selectionDiff: {
        commits: ["c3", "c2", "c1"],
        files: [file("docs/zebra.md", "M"), file("src/alpha.ts", "A")],
        loading: false,
        error: null,
      },
    });
    render(<MergedSelectionInspector />);
    expect(screen.getAllByRole("listitem").map((el) => el.textContent)[0]).toContain("zebra.md");

    await user.click(screen.getByRole("button", { name: "Display options: List" }));
    expect(await screen.findByRole("group", { name: "View" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Group by" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Order" })).not.toBeInTheDocument();

    await user.click(within(screen.getByRole("group", { name: "Sort by" })).getByRole("button", { name: "Name" }));
    expect(screen.getAllByRole("listitem").map((el) => el.textContent)[0]).toContain("alpha.ts");

    await user.click(within(screen.getByRole("group", { name: "View" })).getByRole("button", { name: "Tree" }));
    expect(screen.getByText("docs")).toBeInTheDocument();
    expect(screen.getByText("src")).toBeInTheDocument();
  });

  it("renders the merged list for a non-contiguous selection too (no hint)", () => {
    // A gapped pick (c3 + c1, skipping c2) still merges — the union is computed
    // by the backend, so the inspector shows the file list, never a hint.
    useRepo.setState({
      selectedCommits: ["c3", "c1"],
      selectionDiff: {
        commits: ["c3", "c1"],
        files: [file("src/app.ts", "M")],
        loading: false,
        error: null,
      },
    });

    render(<MergedSelectionInspector />);

    expect(screen.getByText("2 commits selected")).toBeInTheDocument();
    expect(screen.getByText("app.ts")).toBeInTheDocument();
    expect(screen.getByText("review all →")).toBeInTheDocument();
    expect(screen.queryByText(/contiguous range/i)).not.toBeInTheDocument();
  });

  it("shows a loading placeholder until the union arrives", () => {
    useRepo.setState({
      selectedCommits: ["c3", "c1"],
      selectionDiff: { commits: ["c3", "c1"], files: [], loading: true, error: null },
    });

    render(<MergedSelectionInspector />);

    expect(screen.getByText("Loading merged diff…")).toBeInTheDocument();
    expect(screen.queryByText("review all →")).not.toBeInTheDocument();
  });

  it("opens Restore from the newest selected commit when the tip owns the path", async () => {
    const user = userEvent.setup();
    // The tip commit (c3) has a restorable blob at the path.
    const probe = vi.fn().mockResolvedValue(true);
    useRepo.setState({
      selectedCommits: ["c3", "c1"],
      selectionDiff: {
        commits: ["c3", "c1"],
        files: [file("src/app.ts", "M")],
        loading: false,
        error: null,
      },
      commitPathIsRestorable: probe,
    });
    render(<MergedSelectionInspector />);

    await user.pointer({ keys: "[MouseRight>]", target: screen.getByText("app.ts") });
    await waitFor(() =>
      expect(fileMenuOf(useUi.getState())).toEqual(
        expect.objectContaining({ kind: FileMenuKind.Committed, path: "src/app.ts", restore: { commitOid: "c3" } }),
      ),
    );
    expect(probe).toHaveBeenCalledWith("c3", "src/app.ts");
  });

  it("omits Restore when the selection tip doesn't own the path", async () => {
    const user = userEvent.setup();
    // Non-contiguous selection where the path isn't present at the tip: the
    // per-file probe fails closed, so the menu opens without a Restore verb.
    const probe = vi.fn().mockResolvedValue(false);
    useRepo.setState({
      selectedCommits: ["c3", "c1"],
      selectionDiff: {
        commits: ["c3", "c1"],
        files: [file("src/app.ts", "M")],
        loading: false,
        error: null,
      },
      commitPathIsRestorable: probe,
    });
    render(<MergedSelectionInspector />);

    await user.pointer({ keys: "[MouseRight>]", target: screen.getByText("app.ts") });
    await waitFor(() =>
      expect(fileMenuOf(useUi.getState())).toEqual(
        expect.objectContaining({ kind: FileMenuKind.Committed, path: "src/app.ts" }),
      ),
    );
    expect(fileMenuOf(useUi.getState())).toEqual({
      kind: FileMenuKind.Committed,
      x: expect.any(Number),
      y: expect.any(Number),
      path: "src/app.ts",
    });
    expect(probe).toHaveBeenCalledWith("c3", "src/app.ts");
  });

  it("opens no menu when the selection changed while the restore probe was running", async () => {
    const user = userEvent.setup();
    let settle!: (restorable: boolean) => void;
    const probe = vi.fn(() => new Promise<boolean>((done) => (settle = done)));
    const select = (commits: string[]) =>
      useRepo.setState({
        selectedCommits: commits,
        selectionDiff: { commits, files: [file("src/app.ts", "M")], loading: false, error: null },
      });
    select(["c3", "c1"]);
    useRepo.setState({ commitPathIsRestorable: probe });
    render(<MergedSelectionInspector />);

    await user.pointer({ keys: "[MouseRight>]", target: screen.getByText("app.ts") });
    expect(probe).toHaveBeenCalledWith("c3", "src/app.ts");
    act(() => select(["c2", "c1"]));
    await act(async () => settle(true));

    expect(fileMenuOf(useUi.getState())).toBeNull();
  });

  it("skips the probe entirely for a deleted-in-union path", async () => {
    const user = userEvent.setup();
    const probe = vi.fn().mockResolvedValue(true);
    useRepo.setState({
      selectedCommits: ["c3", "c1"],
      selectionDiff: {
        commits: ["c3", "c1"],
        files: [file("src/gone.ts", "D")],
        loading: false,
        error: null,
      },
      commitPathIsRestorable: probe,
    });
    render(<MergedSelectionInspector />);

    await user.pointer({ keys: "[MouseRight>]", target: screen.getByText("gone.ts") });
    await waitFor(() => expect(fileMenuOf(useUi.getState())?.path).toBe("src/gone.ts"));
    expect(fileMenuOf(useUi.getState())).toEqual({
      kind: FileMenuKind.Committed,
      x: expect.any(Number),
      y: expect.any(Number),
      path: "src/gone.ts",
    });
    // A "D" row can never restore, so the frontend never round-trips to probe it.
    expect(probe).not.toHaveBeenCalled();
  });

  it("offers the range view toggle for a committed multi-selection (#692)", async () => {
    const user = userEvent.setup();
    useRepo.setState({
      selectedCommits: ["c3", "c1"],
      selectionDiff: {
        commits: ["c3", "c1"],
        files: [file("src/app.ts", "M")],
        loading: false,
        error: null,
      },
    });
    render(<MergedSelectionInspector />);

    await user.click(screen.getByRole("button", { name: "Range" }));
    expect(useUi.getState().selectionView).toBe("range");
  });

  it("hides the range toggle when the graph cannot resolve the endpoints", () => {
    useRepo.setState({
      graph: null,
      selectedCommits: ["c3", "c1"],
      selectionDiff: {
        commits: ["c3", "c1"],
        files: [file("src/app.ts", "M")],
        loading: false,
        error: null,
      },
    });
    render(<MergedSelectionInspector />);

    expect(screen.queryByRole("button", { name: "Range" })).not.toBeInTheDocument();
  });

  it("hides the range toggle when the pick ends at the working tree", () => {
    // Commits + WIP is a range either way — there is no union/range choice.
    useRepo.setState({
      wipSelected: true,
      selectedCommits: ["c3", "c1"],
      selectionDiff: {
        commits: ["c3", "c1"],
        workingBase: "c1",
        files: [file("src/app.ts", "M")],
        loading: false,
        error: null,
      },
    });
    render(<MergedSelectionInspector />);

    expect(screen.queryByRole("button", { name: "Range" })).not.toBeInTheDocument();
  });

  it("toggles an open merged file diff closed on re-click and stays non-toggling behind another view", async () => {
    const user = userEvent.setup();
    useRepo.setState({
      selectedCommits: ["c3", "c1"],
      selectionDiff: {
        commits: ["c3", "c1"],
        files: [file("src/app.ts", "M")],
        loading: false,
        error: null,
      },
    });
    render(<MergedSelectionInspector />);

    const row = screen.getByRole("button", { name: /app\.ts/ });
    const list = screen.getByRole("list");
    expect(row).not.toHaveAttribute("aria-current");

    await user.click(row);
    expect(useRepo.getState().selectedFile).toEqual({ path: "src/app.ts", source: "commit" });
    expect(row).toHaveAttribute("aria-current", "true");

    invokeMock.mockClear();
    await user.click(row);
    expect(useRepo.getState().selectedFile).toBeNull();
    expect(row).not.toHaveAttribute("aria-current");
    expect(invokeMock).not.toHaveBeenCalled();
    expect(list.contains(document.activeElement)).toBe(true);

    // When a file viewer covers the diff, the row is inactive and clicking opens the diff instead.
    act(() => {
      useRepo.setState({
        selectedFile: { path: "src/app.ts", source: "commit" },
        fileView: { path: "README.md", content: null, loading: false, error: null },
      });
    });
    expect(row).not.toHaveAttribute("aria-current");
    await user.click(row);
    expect(useRepo.getState().fileView).toBeNull();
    expect(useRepo.getState().selectedFile).toEqual({ path: "src/app.ts", source: "commit" });
    expect(row).toHaveAttribute("aria-current", "true");
  });

  it("keeps advancing with arrow keys behind a stacked-review overlay", () => {
    useRepo.setState({
      selectedCommits: ["c3", "c1"],
      selectionDiff: {
        commits: ["c3", "c1"],
        files: [file("src/app.ts", "M"), file("src/new.ts", "A")],
        loading: false,
        error: null,
      },
      selectedFile: null,
    });
    useUi.setState({
      stackedReview: { kind: "selection", commits: ["c3", "c1"], title: "Reviewing 2 files" },
    });
    render(<MergedSelectionInspector />);

    const list = screen.getByRole("list");
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(useRepo.getState().selectedFile).toEqual({ path: "src/app.ts", source: "commit" });
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(useRepo.getState().selectedFile).toEqual({ path: "src/new.ts", source: "commit" });
  });
});
