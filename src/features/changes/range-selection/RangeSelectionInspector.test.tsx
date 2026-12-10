import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitNode, RepoGraph } from "@/lib/api";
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

// Linear chain: c1 (root) ← c2 ← c3. Picking c1 + c3 spans all three commits.
const graph: RepoGraph = {
  commits: [
    node({ id: "c3", shortId: "ccc333", summary: "newest commit", parents: ["c2"], row: 0 }),
    node({ id: "c2", shortId: "bbb222", summary: "middle commit", parents: ["c1"], row: 1 }),
    node({ id: "c1", shortId: "aaa111", summary: "oldest commit", row: 2 }),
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
  selectedFile: null,
  fileDiff: null,
  diffLoading: false,
  rangeSwapped: false,
});

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (command: string) =>
    command === "compare_refs" ? compareResult() : null,
  );
  useRepo.setState(selectionState());
  useUi.setState({ menu: null, stackedReview: null, selectionView: "range" });
});

describe("RangeSelectionInspector", () => {
  it("renders the A…B header with titles, direction and the accumulated disclosure", async () => {
    render(<RangeSelectionInspector base="c1" head="c3" />);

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
    render(<RangeSelectionInspector base="c1" head="c3" />);

    await waitFor(() => expect(screen.getByText("app.ts")).toBeInTheDocument());
    expect(invokeMock).toHaveBeenCalledWith(
      "compare_refs",
      expect.objectContaining({ base: "c1", head: "c3" }),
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
    render(<RangeSelectionInspector base="c1" head="c3" />);

    await waitFor(() => expect(screen.getByText("app.ts")).toBeInTheDocument());
    await user.click(screen.getByText("app.ts"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "compare_file_diff",
        expect.objectContaining({ base: "c1", head: "c3", file: "src/app.ts" }),
      ),
    );
  });

  it("swapping flips the fetch direction, displayed order, and reads behind count", async () => {
    const user = userEvent.setup();
    invokeMock.mockImplementation(async (command: string, args?: { base?: string; head?: string }) =>
      command === "compare_refs"
        ? args?.base === "c3"
          // Real git graph_ahead_behind(c1, c3) returns ahead = 0, behind = 3 when swapped.
          ? compareResult(0, 3)
          : compareResult(3, 0)
        : null,
    );
    const view = render(<RangeSelectionInspector base="c1" head="c3" />);
    await waitFor(() => expect(screen.getByText("app.ts")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Swap direction" }));
    expect(useRepo.getState().rangeSwapped).toBe(true);

    // RightPanel re-derives the route from the flipped store state and hands
    // the inspector the swapped endpoints.
    view.rerender(<RangeSelectionInspector base="c3" head="c1" />);
    expect(screen.getByText("ccc333…aaa111")).toBeInTheDocument();
    expect(screen.getByText("newest commit → oldest commit")).toBeInTheDocument();
    await waitFor(() =>
      expect(invokeMock).toHaveBeenLastCalledWith(
        "compare_refs",
        expect.objectContaining({ base: "c3", head: "c1" }),
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Viewing everything between the endpoints — 3 commits (1 not selected)"),
      ).toBeInTheDocument(),
    );
  });

  it("toggles back and forth between range and merged without losing the view", async () => {
    const user = userEvent.setup();
    render(<RangeSelectionInspector base="c1" head="c3" />);
    expect(useUi.getState().selectionView).toBe("range");

    await user.click(screen.getByRole("button", { name: "Merged" }));
    expect(useUi.getState().selectionView).toBe("merged");

    // Coming back keeps working — the toggle state lives on `useUi`, not local.
    await user.click(screen.getByRole("button", { name: "Range" }));
    expect(useUi.getState().selectionView).toBe("range");
  });

  it("discloses commits inside the range that were never selected", async () => {
    // Three picks, but the range (ahead = 5) covers two unselected commits.
    useRepo.setState({ selectedCommits: ["c3", "c2", "c1"] });
    invokeMock.mockImplementation(async (command: string) =>
      command === "compare_refs" ? compareResult(5, 0) : null,
    );
    render(<RangeSelectionInspector base="c1" head="c3" />);

    await waitFor(() =>
      expect(screen.getByText(/5 commits \(2 not selected\)/)).toBeInTheDocument(),
    );
  });

  it("shows the loading placeholder, then an error if the read fails", async () => {
    invokeMock.mockImplementation(async () => Promise.reject(new Error("boom")));
    render(<RangeSelectionInspector base="c1" head="c3" />);

    expect(screen.getByText("Loading range diff…")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("boom")).toBeInTheDocument());
  });

  it("stops loading when no repo is open (fetchRangeFiles resolves null)", async () => {
    useRepo.setState({ summary: null });
    render(<RangeSelectionInspector base="c1" head="c3" />);

    await waitFor(() =>
      expect(screen.getByText("No file changes between the endpoints.")).toBeInTheDocument(),
    );
  });

  it("review all opens the range review surface for the displayed direction", async () => {
    const user = userEvent.setup();
    render(<RangeSelectionInspector base="c1" head="c3" />);
    await waitFor(() => expect(screen.getByText("review all →")).toBeInTheDocument());

    await user.click(screen.getByText("review all →"));
    expect(useUi.getState().stackedReview).toEqual(
      expect.objectContaining({ kind: "range", base: "c1", head: "c3" }),
    );
  });

  it("offers Restore from the head endpoint when the tip owns the path", async () => {
    const user = userEvent.setup();
    const probe = vi.fn().mockResolvedValue(true);
    useRepo.setState({ commitPathIsRestorable: probe });
    render(<RangeSelectionInspector base="c1" head="c3" />);
    await waitFor(() => expect(screen.getByText("app.ts")).toBeInTheDocument());

    await user.pointer({ keys: "[MouseRight>]", target: screen.getByText("app.ts") });
    await waitFor(() => expect(useUi.getState().menu).not.toBeNull());
    expect(useUi.getState().menu?.state).toEqual(
      expect.objectContaining({ path: "src/app.ts", restore: { commitOid: "c3" } }),
    );
    expect(probe).toHaveBeenCalledWith("c3", "src/app.ts");
  });
});
