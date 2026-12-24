import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitNode, RepoGraph } from "@/lib/api";
import { FileListSort, FileListView } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { summary } from "@/test/repoFixtures";
import { RangeSelectionInspector } from "./RangeSelectionInspector";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const node = (over: Partial<CommitNode>): CommitNode => ({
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

// Linear chain: c0 (root) ← c1 ← c2 ← c3. Picking c1 + c3 diffs c0..c3 (all 3 commits).
const graph: RepoGraph = {
  commits: [
    node({ id: "c3", shortId: "ccc333", summary: "newest commit", parents: ["c2"], row: 0 }),
    node({ id: "c2", shortId: "bbb222", summary: "middle commit", parents: ["c1"], row: 1 }),
    node({ id: "c1", shortId: "aaa111", summary: "oldest commit", parents: ["c0"], row: 2 }),
    node({ id: "c0", shortId: "000000", summary: "base parent", parents: [], row: 3 }),
  ],
  edges: [],
  laneCount: 1,
  wipLane: null,
  head: "c3",
  truncated: false,
};

const compareResult = (ahead = 3, behind = 0) => ({
  files: [
    { path: "src/app.ts", status: "M", add: 4, del: 1, binary: false },
    { path: "src/new.ts", status: "A", add: 9, del: 0, binary: false },
  ],
  add: 13,
  del: 1,
  ahead,
  behind,
});

const selectionState = () => ({
  summary,
  graph,
  selectedCommit: "c3",
  selectedCommits: ["c3", "c1"],
  selectionDiff: { commits: ["c3", "c1"], files: [], loading: false, error: null },
  rangeFiles: null,
  selectedFile: null,
  fileDiff: null,
  fileView: null,
  compare: null,
  fileHistory: null,
  operation: null,
  diffLoading: false,
  rangeSwapped: false,
});

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (command: string) =>
    command === "compare_refs" ? compareResult() : null,
  );
  useRepo.setState(selectionState());
  useUi.setState({
    menu: null,
    leftTab: "history",
    stackedReview: null,
    changesAll: false,
    selectionView: "range",
    fileListView: FileListView.Path,
    fileListSort: FileListSort.Path,
  });
});

describe("RangeSelectionInspector", () => {
  it("renders the A…B header with titles, direction and the accumulated disclosure", async () => {
    render(<RangeSelectionInspector base="c0" head="c3" />);

    expect(screen.getByText("aaa111…ccc333")).toBeInTheDocument();
    expect(screen.getByText("oldest commit → newest commit")).toBeInTheDocument();
    // Never flash "0 commits" before compare_refs settles.
    expect(screen.queryByText(/0 commits/)).not.toBeInTheDocument();
    // Two picks, but the range spans three commits — the unpicked middle one
    // is disclosed rather than silently swallowed (#692's core complaint).
    await waitFor(() =>
      expect(screen.getByText("Viewing everything between the endpoints — 3 commits (1 not selected)")).toBeInTheDocument(),
    );
  });

  it("lists the accumulated files (compare_refs), not the union", async () => {
    render(<RangeSelectionInspector base="c0" head="c3" />);

    await waitFor(() => expect(screen.getByText("app.ts")).toBeInTheDocument());
    expect(invokeMock).toHaveBeenCalledWith(
      "compare_refs",
      expect.objectContaining({ base: "c0", head: "c3" }),
    );
    expect(screen.getByText("review all →")).toBeInTheDocument();
  });

  it("fetches per-file diffs through the range route", async () => {
    const user = userEvent.setup();
    invokeMock.mockImplementation(async (command: string) =>
      command === "compare_refs"
        ? compareResult()
        : { path: "src/app.ts", status: "M", add: 4, del: 1, binary: false, truncated: false, lines: [] },
    );
    render(<RangeSelectionInspector base="c0" head="c3" />);

    await waitFor(() => expect(screen.getByText("app.ts")).toBeInTheDocument());
    await user.click(screen.getByText("app.ts"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "compare_file_diff",
        expect.objectContaining({ base: "c0", head: "c3", file: "src/app.ts" }),
      ),
    );
  });

  it("swapping flips the fetch direction, displayed order, and reads behind count", async () => {
    const user = userEvent.setup();
    invokeMock.mockImplementation(async (command: string, args?: { base?: string; head?: string }) =>
      command === "compare_refs"
        ? args?.base === "c3"
          // Real git graph_ahead_behind(c0, c3) returns ahead = 0, behind = 3 when swapped.
          ? compareResult(0, 3)
          : compareResult(3, 0)
        : null,
    );
    const view = render(<RangeSelectionInspector base="c0" head="c3" />);
    await waitFor(() => expect(screen.getByText("app.ts")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Swap direction" }));
    expect(useRepo.getState().rangeSwapped).toBe(true);

    // RightPanel re-derives the route from the flipped store state and hands
    // the inspector the swapped endpoints.
    view.rerender(<RangeSelectionInspector base="c3" head="c0" />);
    expect(screen.getByText("ccc333…aaa111")).toBeInTheDocument();
    expect(screen.getByText("newest commit → oldest commit")).toBeInTheDocument();
    await waitFor(() =>
      expect(invokeMock).toHaveBeenLastCalledWith(
        "compare_refs",
        expect.objectContaining({ base: "c3", head: "c0" }),
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Viewing everything between the endpoints — 3 commits (1 not selected)"),
      ).toBeInTheDocument(),
    );
  });

  it("discloses unselected middle commits when the oldest pick is a root commit in both directions", async () => {
    const rootGraph: RepoGraph = {
      commits: [
        node({ id: "tip", shortId: "tip111", summary: "tip", parents: ["middle"], row: 0 }),
        node({ id: "middle", shortId: "mid222", summary: "middle", parents: ["root"], row: 1 }),
        node({ id: "root", shortId: "rot000", summary: "root", parents: [], row: 2 }),
      ],
      edges: [],
      laneCount: 1,
      wipLane: null,
      head: "tip",
      truncated: false,
    };
    useRepo.setState({ graph: rootGraph, selectedCommit: "tip", selectedCommits: ["tip", "root"] });
    invokeMock.mockImplementation(async (command: string, args?: { base?: string }) =>
      command === "compare_refs"
        ? args?.base === "tip"
          ? compareResult(0, 2)
          : compareResult(2, 0)
        : null,
    );

    const view = render(<RangeSelectionInspector base="root" head="tip" />);
    await waitFor(() =>
      expect(
        screen.getByText("Viewing everything between the endpoints — 2 commits (1 not selected)"),
      ).toBeInTheDocument(),
    );

    view.rerender(<RangeSelectionInspector base="tip" head="root" />);
    await waitFor(() =>
      expect(
        screen.getByText("Viewing everything between the endpoints — 2 commits (1 not selected)"),
      ).toBeInTheDocument(),
    );
  });

  it("discloses unselected commits on both branches of a divergent range in both directions", async () => {
    const divergentGraph: RepoGraph = {
      commits: [
        node({ id: "q2", shortId: "qqq222", summary: "branch q tip", parents: ["q1"], timestamp: 40, row: 0 }),
        node({ id: "q1", shortId: "qqq111", summary: "branch q mid", parents: ["m"], timestamp: 30, row: 1 }),
        node({ id: "p2", shortId: "ppp222", summary: "branch p tip", parents: ["p1"], timestamp: 20, row: 2 }),
        node({ id: "p1", shortId: "ppp111", summary: "branch p mid", parents: ["m"], timestamp: 10, row: 3 }),
        node({ id: "m", shortId: "mmm000", summary: "merge base", parents: [], timestamp: 5, row: 4 }),
      ],
      edges: [],
      laneCount: 2,
      wipLane: null,
      head: "q2",
      truncated: false,
    };
    useRepo.setState({ graph: divergentGraph, selectedCommit: "q2", selectedCommits: ["q2", "p2"] });
    invokeMock.mockImplementation(async (command: string) =>
      command === "compare_refs" ? compareResult(2, 2) : null,
    );

    const view = render(<RangeSelectionInspector base="p2" head="q2" />);
    await waitFor(() =>
      expect(
        screen.getByText("Viewing everything between the endpoints — 4 commits (2 not selected)"),
      ).toBeInTheDocument(),
    );

    view.rerender(<RangeSelectionInspector base="q2" head="p2" />);
    await waitFor(() =>
      expect(
        screen.getByText("Viewing everything between the endpoints — 4 commits (2 not selected)"),
      ).toBeInTheDocument(),
    );
  });

  it("toggles back and forth between range and merged without losing the view", async () => {
    const user = userEvent.setup();
    render(<RangeSelectionInspector base="c0" head="c3" />);
    expect(useUi.getState().selectionView).toBe("range");

    await user.click(screen.getByRole("button", { name: "Merged" }));
    expect(useUi.getState().selectionView).toBe("merged");

    // Coming back keeps working — the toggle state lives on `useUi`, not local.
    await user.click(screen.getByRole("button", { name: "Range" }));
    expect(useUi.getState().selectionView).toBe("range");
  });

  it("discloses commits inside the range that were never selected", async () => {
    // Three picks inside c0..c3, and the range (ahead = 5) covers two unselected commits.
    useRepo.setState({ selectedCommits: ["c3", "c2", "c1"] });
    invokeMock.mockImplementation(async (command: string) =>
      command === "compare_refs" ? compareResult(5, 0) : null,
    );
    render(<RangeSelectionInspector base="c0" head="c3" />);

    await waitFor(() =>
      expect(screen.getByText(/5 commits \(2 not selected\)/)).toBeInTheDocument(),
    );
  });

  it("shows the loading placeholder, then an error if the read fails", async () => {
    invokeMock.mockImplementation(async () => Promise.reject(new Error("boom")));
    render(<RangeSelectionInspector base="c0" head="c3" />);

    expect(screen.getByText("Loading range diff…")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("boom")).toBeInTheDocument());
  });

  it("stops loading when no repo is open (fetchRangeFiles resolves null)", async () => {
    useRepo.setState({ summary: null });
    render(<RangeSelectionInspector base="c0" head="c3" />);

    await waitFor(() =>
      expect(screen.getByText("No file changes between the endpoints.")).toBeInTheDocument(),
    );
  });

  it("review all opens the range review surface for the displayed direction", async () => {
    const user = userEvent.setup();
    render(<RangeSelectionInspector base="c0" head="c3" />);
    await waitFor(() => expect(screen.getByText("review all →")).toBeInTheDocument());

    await user.click(screen.getByText("review all →"));
    expect(useUi.getState().stackedReview).toEqual(
      expect.objectContaining({ kind: "range", base: "c0", head: "c3" }),
    );
  });

  it("offers Restore from the head endpoint when the tip owns the path", async () => {
    const user = userEvent.setup();
    const probe = vi.fn().mockResolvedValue(true);
    useRepo.setState({ commitPathIsRestorable: probe });
    render(<RangeSelectionInspector base="c0" head="c3" />);
    await waitFor(() => expect(screen.getByText("app.ts")).toBeInTheDocument());

    await user.pointer({ keys: "[MouseRight>]", target: screen.getByText("app.ts") });
    await waitFor(() => expect(useUi.getState().menu).not.toBeNull());
    expect(useUi.getState().menu?.state).toEqual(
      expect.objectContaining({ path: "src/app.ts", restore: { commitOid: "c3" } }),
    );
    expect(probe).toHaveBeenCalledWith("c3", "src/app.ts");
  });

  it("opens no menu when the inspector closed while the restore probe was running", async () => {
    const user = userEvent.setup();
    let settle!: (restorable: boolean) => void;
    const probe = vi.fn(() => new Promise<boolean>((done) => (settle = done)));
    useRepo.setState({ commitPathIsRestorable: probe });
    const { unmount } = render(<RangeSelectionInspector base="c0" head="c3" />);
    await waitFor(() => expect(screen.getByText("app.ts")).toBeInTheDocument());

    await user.pointer({ keys: "[MouseRight>]", target: screen.getByText("app.ts") });
    expect(probe).toHaveBeenCalled();
    unmount();
    await act(async () => settle(true));

    expect(useUi.getState().menu).toBeNull();
  });

  it("toggles an open range file diff closed on re-click and opens when covered by another view", async () => {
    const user = userEvent.setup();
    invokeMock.mockImplementation(async (command: string) =>
      command === "compare_refs"
        ? compareResult()
        : { path: "src/app.ts", status: "M", add: 4, del: 1, binary: false, truncated: false, lines: [] },
    );
    render(<RangeSelectionInspector base="c0" head="c3" />);

    const row = await screen.findByRole("button", { name: /app\.ts/ });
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

  it("keeps advancing with arrow keys behind a stacked-review overlay", async () => {
    useUi.setState({
      stackedReview: { kind: "range", base: "c0", head: "c3", title: "Reviewing 2 files" },
    });
    render(<RangeSelectionInspector base="c0" head="c3" />);

    await screen.findByRole("button", { name: /app\.ts/ });
    const list = screen.getByRole("list");
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(useRepo.getState().selectedFile).toEqual({ path: "src/app.ts", source: "commit" });
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(useRepo.getState().selectedFile).toEqual({ path: "src/new.ts", source: "commit" });
  });

  it("uses the display options popover to sort by Name and switch to Tree view", async () => {
    const user = userEvent.setup();
    invokeMock.mockImplementation(async (command: string) =>
      command === "compare_refs"
        ? {
            files: [
              { path: "docs/zebra.md", status: "M", add: 1, del: 0, binary: false },
              { path: "src/alpha.ts", status: "A", add: 2, del: 0, binary: false },
            ],
            add: 3,
            del: 0,
            ahead: 2,
            behind: 0,
          }
        : null,
    );
    render(<RangeSelectionInspector base="c0" head="c3" />);
    await screen.findByText("zebra.md");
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

  it("retries a failed range fetch when reopened without looping on error", async () => {
    let attempts = 0;
    invokeMock.mockImplementation(async (command: string) => {
      if (command !== "compare_refs") return null;
      attempts += 1;
      if (attempts === 1) throw new Error("transient failure");
      return compareResult(3, 0);
    });

    const first = render(<RangeSelectionInspector base="c0" head="c3" />);
    await screen.findByText(/transient failure/);
    // Must not auto-retry while staying mounted on the error state.
    expect(attempts).toBe(1);

    // Unmounting and remounting (e.g., collapse/expand or Details <-> Files) retries cleanly.
    first.unmount();
    render(<RangeSelectionInspector base="c0" head="c3" />);
    await screen.findByText("app.ts");
    expect(attempts).toBe(2);
    expect(screen.queryByText(/transient failure/)).not.toBeInTheDocument();
  });
});
