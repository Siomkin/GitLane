import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { CommitNode, FileChange, RepoGraph, StashEntry } from "@/lib/api";
import { beginBranchPointerDrag } from "@/hooks/branchPointerDrag";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { applyLocale, resetToDefaultLocale } from "@/lib/i18n/instance";
import { useRepo } from "@/store/repo";
import { rowHeightFor, useUi, actionMenuOf, commitMenuOf, stashMenuOf } from "@/store/ui";
import { formatDate, formatFullDate } from "./rows/model/historyRowShared";
import { HistoryWorkspace } from "./HistoryWorkspace";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const canvasGetContextDescriptor = Object.getOwnPropertyDescriptor(
  HTMLCanvasElement.prototype,
  "getContext",
);
const offsetHeightDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetHeight",
);
const offsetWidthDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetWidth",
);
const clientHeightDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "clientHeight",
);
const clientWidthDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "clientWidth",
);
const scrollHeightDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollHeight",
);
const scrollToDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollTo",
);

// The DAG canvas (GraphLayer) calls getContext, which jsdom doesn't implement —
// stub it to null so the painter early-returns instead of throwing in the effect.
beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: vi.fn(() => null),
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      return this.getAttribute("data-testid") === "history-scroll" ? 340 : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get() {
      return this.getAttribute("data-testid") === "history-scroll" ? 800 : 0;
    },
  });
  // virtual-core sizes the scroll viewport from clientHeight/clientWidth.
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get() {
      return this.offsetHeight;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get() {
      return this.offsetWidth;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get() {
      if (this.getAttribute("data-testid") !== "history-scroll") return 0;
      return Number.parseFloat((this.firstElementChild as HTMLElement | null)?.style.height ?? "0");
    },
  });
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value: function scrollTo(options?: ScrollToOptions | number, y?: number) {
      this.scrollTop =
        typeof options === "number" ? (y ?? 0) : (options?.top ?? this.scrollTop);
      // Browsers fire these after the call returns, so never during a React commit.
      queueMicrotask(() => {
        this.dispatchEvent(new Event("scroll"));
        this.dispatchEvent(new Event("scrollend"));
      });
    },
  });
});

afterAll(() => {
  for (const [prototype, property, descriptor] of [
    [HTMLCanvasElement.prototype, "getContext", canvasGetContextDescriptor],
    [HTMLElement.prototype, "offsetHeight", offsetHeightDescriptor],
    [HTMLElement.prototype, "offsetWidth", offsetWidthDescriptor],
    [HTMLElement.prototype, "clientHeight", clientHeightDescriptor],
    [HTMLElement.prototype, "clientWidth", clientWidthDescriptor],
    [HTMLElement.prototype, "scrollHeight", scrollHeightDescriptor],
    [HTMLElement.prototype, "scrollTo", scrollToDescriptor],
  ] as const) {
    if (descriptor) {
      Object.defineProperty(prototype, property, descriptor);
    } else {
      Reflect.deleteProperty(prototype, property);
    }
  }
});

const commit = (over: Partial<CommitNode>): CommitNode => ({
  id: "c1",
  shortId: "c1",
  summary: "",
  body: "",
  authorName: "",
  authorEmail: "",
  timestamp: 0,
  parents: [],
  lane: 0,
  row: 0,
  refs: [],
  ...over,
});
const c1 = commit({ id: "c1", shortId: "c1", summary: "alpha fix", row: 0 });
const c2 = commit({ id: "c2", shortId: "c2", summary: "beta feature", row: 1, parents: ["c1"] });
const c3 = commit({ id: "c3", shortId: "c3", summary: "gamma chore", row: 2, parents: ["c2"] });
const graph: RepoGraph = { commits: [c1, c2, c3], edges: [], laneCount: 1, wipLane: null, head: "c3", truncated: false };
const file: FileChange = { path: "a.ts", status: "M", add: 1, del: 0, binary: false };
const stash: StashEntry = { index: 0, message: "my stash", oid: "s1", timestamp: 0, baseOid: "c2", baseTimestamp: 0, context: [] };
const compactRowHeight = rowHeightFor("Compact");

// A matched summary is split across <mark> highlight nodes, so match on full
// textContent and pick the innermost element, then climb to the row (role=button).
// Scoped to the graph's scroll container: while a query is active the search
// bar's results panel repeats the same summary text above the rows.
const deepestWithText = (text: string) => {
  const all = within(screen.getByTestId("history-scroll")).getAllByText(
    (_, node) => node?.textContent?.trim() === text,
  );
  return all.find((el) => !all.some((o) => o !== el && el.contains(o)))!;
};
const rowFor = (msg: string) => deepestWithText(msg).closest('[role="button"]')!;

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue([]);
  useRepo.setState({
    summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c3", detached: false, unborn: false, isWorktree: false },
    graph,
    graphLoading: false,
    changes: { staged: [], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
    stashes: [],
    commitFiles: [],
    selectedFile: null,
    fileDiff: null,
    selectedCommit: null,
    selectedCommits: [],
    wipSelected: false,
  });
  useUi.setState({
    histQuery: "",
    histFilter: "all",
    histSearchOpen: false,
    histFilterOpen: false,
    graphWidthsByRepo: {},
    density: "Compact",
    draggingFrom: null,
    menu: null,
    stackedReview: null,
  });
});

afterEach(() => {
  resetToDefaultLocale();
});

describe("HistoryWorkspace — graph density", () => {
  it("re-measures row heights when density changes without a remount", () => {
    useUi.setState({ density: "Comfortable" });
    render(<HistoryWorkspace />);
    const rowHeight = () => (rowFor("alpha fix") as HTMLElement).style.height;
    expect(rowHeight()).toBe(`${rowHeightFor("Comfortable")}px`);

    // Without resetting the virtualizer's measurement cache, the rows keep the
    // Comfortable height until a remount even though `rowHeight` changed.
    act(() => useUi.setState({ density: "Compact" }));
    expect(rowHeight()).toBe(`${rowHeightFor("Compact")}px`);
  });
});

describe("HistoryWorkspace — repo-scoped graph width", () => {
  it("stores graph column width by repo path and restores it on repo switch", () => {
    const { rerender } = render(<HistoryWorkspace />);
    const handle = screen.getByTitle("Drag to resize the graph column");
    const startLeft = Number(handle.getAttribute("aria-valuenow"));

    fireEvent.pointerDown(handle, { clientX: startLeft });
    fireEvent.pointerMove(window, { clientX: 300 });
    expect(useUi.getState().graphWidthsByRepo["/r"]).toBeUndefined();
    fireEvent.pointerUp(window, { clientX: 300 });

    expect(useUi.getState().graphWidthsByRepo["/r"]).toBe(300);

    useRepo.setState({
      summary: { path: "/other", workdir: "/other", headBranch: "main", headOid: "c3", detached: false, unborn: false, isWorktree: false },
    });
    rerender(<HistoryWorkspace />);
    expect(screen.getByTitle("Drag to resize the graph column")).not.toHaveAttribute("aria-valuenow", "300");

    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c3", detached: false, unborn: false, isWorktree: false },
    });
    rerender(<HistoryWorkspace />);
    expect(screen.getByTitle("Drag to resize the graph column")).toHaveAttribute("aria-valuenow", "300");
  });

  it("keeps width clamping when storing repo-scoped graph widths", () => {
    useUi.getState().setRepoGraphWidth("/r", 12);
    useUi.getState().setRepoGraphWidth("/other", 900);

    expect(useUi.getState().graphWidthsByRepo).toMatchObject({
      "/r": 48,
      "/other": 640,
    });
  });
});

describe("HistoryWorkspace — search highlight/dim", () => {
  it("renders every commit at full strength when no search is active", () => {
    render(<HistoryWorkspace />);
    expect(screen.getByText("3 commits")).toBeInTheDocument();
    for (const msg of ["alpha fix", "beta feature", "gamma chore"]) {
      expect(rowFor(msg).className).not.toMatch(/opacity-25/);
    }
  });

  it("keeps non-matching commits visible but dims them, leaving matches solid", () => {
    useUi.setState({ histSearchOpen: true, histQuery: "beta" });
    render(<HistoryWorkspace />);
    // All three rows are still in the DOM — search highlights, never filters out.
    expect(screen.getByText("alpha fix")).toBeInTheDocument();
    expect(screen.getByText("gamma chore")).toBeInTheDocument();
    expect(screen.getByText("1 match")).toBeInTheDocument();
    expect(rowFor("beta feature").className).not.toMatch(/opacity-25/);
    expect(rowFor("alpha fix").className).toMatch(/opacity-25/);
    expect(rowFor("gamma chore").className).toMatch(/opacity-25/);
  });

  it("marks the matched substring inside a matching commit (3+ char query)", () => {
    useUi.setState({ histSearchOpen: true, histQuery: "beta" });
    render(<HistoryWorkspace />);
    const marks = Array.from(rowFor("beta feature").querySelectorAll("mark")).map((m) => m.textContent);
    expect(marks).toEqual(["beta"]);
  });

  it("dims but does not mark when the query is under 3 chars", () => {
    useUi.setState({ histSearchOpen: true, histQuery: "be" });
    const { container } = render(<HistoryWorkspace />);
    expect(container.querySelectorAll("mark")).toHaveLength(0); // no substring highlight yet
    expect(rowFor("alpha fix").className).toMatch(/opacity-25/); // …but dimming is already on
  });

  it("keeps a selected non-matching commit at full strength", () => {
    useRepo.setState({ selectedCommit: "c1", selectedCommits: ["c1"] });
    useUi.setState({ histSearchOpen: true, histQuery: "beta" });
    render(<HistoryWorkspace />);
    expect(rowFor("alpha fix").className).not.toMatch(/opacity-25/);
    expect(rowFor("gamma chore").className).toMatch(/opacity-25/);
  });

  it("dims the synthetic WIP and stash rows while searching, but not when inert", () => {
    useRepo.setState({ changes: { staged: [file], unstaged: [], conflicted: [], advanced: emptyAdvancedState }, stashes: [stash] });
    // Inert: WIP + stash render at full strength.
    const { unmount } = render(<HistoryWorkspace />);
    expect(screen.getByText("WIP").closest("button")!.className).not.toMatch(/opacity-25/);
    expect(screen.getByText("my stash").closest('[role="button"]')!.className).not.toMatch(/opacity-25/);
    unmount();
    // Searching: neither is a commit match, so both fade with the rest.
    useUi.setState({ histSearchOpen: true, histQuery: "beta" });
    render(<HistoryWorkspace />);
    expect(screen.getByText("WIP").closest("button")!.className).toMatch(/opacity-25/);
    expect(screen.getByText("my stash").closest('[role="button"]')!.className).toMatch(/opacity-25/);
  });

  it("selects an anchored stash on left click and loads its file list", async () => {
    useRepo.setState({ stashes: [{ ...stash, index: 3, message: "branch stash", oid: "s3" }] });
    invokeMock.mockImplementation((command: string, args: { oid?: string }) =>
      command === "commit_files" && args.oid === "s3" ? Promise.resolve([file]) : Promise.resolve([]),
    );
    render(<HistoryWorkspace />);

    fireEvent.click(screen.getByText("branch stash").closest('[role="button"]')!);

    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("commit_files", { path: "/r", oid: "s3" }));
    expect(useRepo.getState().selectedCommit).toBe("s3");
    expect(useRepo.getState().selectedCommits).toEqual(["s3"]);
    expect(useRepo.getState().commitFiles).toEqual([file]);
    expect(stashMenuOf(useUi.getState())).toBeNull();
    expect(useUi.getState().stackedReview).toBeNull();
  });

  it("opens anchored stash actions from the context menu addressed by stash oid", () => {
    useRepo.setState({ stashes: [{ ...stash, index: 3, message: "branch stash", oid: "s3" }] });
    render(<HistoryWorkspace />);

    fireEvent.contextMenu(screen.getByText("branch stash").closest('[role="button"]')!, {
      clientX: 20,
      clientY: 30,
    });

    expect(stashMenuOf(useUi.getState())).toMatchObject({
      oid: "s3",
      message: "branch stash",
      x: 20,
      y: 30,
    });
    expect(useUi.getState().stackedReview).toBeNull();
  });

  it("renders anchored stashes with an explicit graph marker", () => {
    useRepo.setState({ stashes: [stash] });
    render(<HistoryWorkspace />);

    expect(screen.getByText("my stash")).toBeInTheDocument();
    expect(screen.getByTestId("stash-graph-marker")).toHaveClass("border-dashed");
  });
});

describe("HistoryWorkspace — graph loading skeleton", () => {
  it("renders the history skeleton instead of commits while the graph loads", () => {
    // Mirrors the open flow: summary is committed (shell visible) but the heavy
    // graph payload hasn't landed yet (GL-20).
    useRepo.setState({ graph: null, graphLoading: true });
    render(<HistoryWorkspace />);
    expect(screen.getByLabelText("Loading history")).toBeInTheDocument();
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.queryByText("alpha fix")).not.toBeInTheDocument();
  });

  it("drops the skeleton and paints commits once the graph lands", () => {
    // beforeEach already provides a non-null graph with graphLoading false.
    render(<HistoryWorkspace />);
    expect(screen.queryByLabelText("Loading history")).not.toBeInTheDocument();
    expect(screen.getByText("3 commits")).toBeInTheDocument();
    expect(screen.getByText("alpha fix")).toBeInTheDocument();
  });

  it("signals a load failure instead of reading as an empty repo when the graph fails", () => {
    // commitGraph threw after the summary published: skeleton gone, graph null.
    useRepo.setState({ graph: null, graphLoading: false, error: "fatal: bad object" });
    render(<HistoryWorkspace />);
    // Not "0 commits" (which would look like an empty repository).
    expect(screen.queryByText(/\bcommits\b/)).not.toBeInTheDocument();
    expect(screen.getByText("History unavailable")).toBeInTheDocument();
    expect(screen.getByText("fatal: bad object")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("keeps the failure state after the global error is dismissed", () => {
    // Dismissing the global banner clears `error`, but a settled-but-null graph
    // for an open repo is still a failure — the retry path must survive the
    // dismiss instead of falling through to an empty "0 commits" render (GL-20).
    useRepo.setState({ graph: null, graphLoading: false, error: null });
    render(<HistoryWorkspace />);
    expect(screen.queryByText(/\bcommits\b/)).not.toBeInTheDocument();
    expect(screen.getByText("History unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});

describe("HistoryWorkspace — virtualized history", () => {
  it("mounts the rows scrolled to before the scroll event returns", () => {
    const commits = Array.from({ length: 1_000 }, (_, row) =>
      commit({ id: `c${row}`, shortId: `c${row}`, summary: `commit ${row}`, row }),
    );
    useRepo.setState({
      graph: { commits, edges: [], laneCount: 1, wipLane: null, head: "c0", truncated: false },
    });
    render(<HistoryWorkspace />);
    const scroller = screen.getByTestId("history-scroll");
    scroller.scrollTop = 500 * compactRowHeight;
    // Dispatched outside `act`, which would flush a deferred render too.
    scroller.dispatchEvent(new Event("scroll"));
    expect(screen.getByText("commit 500")).toBeInTheDocument();
  });

  it("bounds mounted commit rows and updates the window while scrolling", async () => {
    const commits = Array.from({ length: 10_000 }, (_, row) =>
      commit({
        id: `c${row}`,
        shortId: `c${row}`,
        summary: `commit ${row}`,
        row,
      }),
    );
    useRepo.setState({
      graph: {
        commits,
        edges: [],
        laneCount: 1,
        wipLane: null,
        head: "c0",
        truncated: false,
      },
    });
    useUi.setState({
      draggingFrom: { kind: "local", name: "feature/large-history" },
    });

    const { container } = render(<HistoryWorkspace />);
    const expectedCanvasHeight = `${(10 + 1 + 2 * 24) * compactRowHeight}px`;
    expect(screen.getAllByRole("button", { name: /commit \d+/ })).toHaveLength(34);
    expect(screen.queryByText("commit 500")).not.toBeInTheDocument();
    const canvas = container.querySelector("canvas")!;
    expect(canvas.style.height).toBe(expectedCanvasHeight);

    let backingStoreWrites = 0;
    let widthVal = canvas.width;
    let heightVal = canvas.height;
    Object.defineProperty(canvas, "width", {
      configurable: true,
      get: () => widthVal,
      set: (value: number) => {
        backingStoreWrites += 1;
        widthVal = value;
      },
    });
    Object.defineProperty(canvas, "height", {
      configurable: true,
      get: () => heightVal,
      set: (value: number) => {
        backingStoreWrites += 1;
        heightVal = value;
      },
    });

    const scroller = screen.getByTestId("history-scroll");
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      writable: true,
      value: 500 * compactRowHeight,
    });
    fireEvent.scroll(scroller);
    fireEvent(scroller, new Event("scrollend"));

    await waitFor(() => expect(screen.getByText("commit 500")).toBeInTheDocument());
    expect(screen.getAllByRole("button", { name: /commit \d+/ }).length).toBeLessThanOrEqual(59);
    expect(screen.queryByText("commit 0")).not.toBeInTheDocument();
    expect(canvas.style.height).toBe(expectedCanvasHeight);
    expect(backingStoreWrites).toBe(0);

    // Scrolling all the way to the bottom edge keeps the exact same canvas height
    // with zero backing-store resizes.
    scroller.scrollTop = 9_990 * compactRowHeight;
    fireEvent.scroll(scroller);
    fireEvent(scroller, new Event("scrollend"));
    await waitFor(() => expect(screen.getByText("commit 9999")).toBeInTheDocument());
    expect(canvas.style.height).toBe(expectedCanvasHeight);
    expect(backingStoreWrites).toBe(0);

    // Return to row 500 for interaction assertions below.
    scroller.scrollTop = 500 * compactRowHeight;
    fireEvent.scroll(scroller);
    fireEvent(scroller, new Event("scrollend"));
    await waitFor(() => expect(screen.getByText("commit 500")).toBeInTheDocument());
    expect(canvas.style.height).toBe(expectedCanvasHeight);
    expect(backingStoreWrites).toBe(0);

    const row = rowFor("commit 500");
    fireEvent.click(row);
    expect(useRepo.getState().selectedCommit).toBe("c500");

    fireEvent.contextMenu(row, { clientX: 40, clientY: 60 });
    expect(commitMenuOf(useUi.getState())).toMatchObject({ sha: "c500", x: 40, y: 60 });

    // Dropping a branch on a commit row is a pointer gesture now (issue #717
    // turned native file drag on, disabling HTML5 dnd): the row declares the
    // target with data attributes and the controller opens the menu at release.
    beginBranchPointerDrag({
      source: { kind: "local", name: "feature/large-history" },
      event: {
        button: 0,
        clientX: 5,
        clientY: 5,
        stopPropagation: () => {},
      } as unknown as ReactPointerEvent<HTMLElement>,
    });
    fireEvent.pointerMove(row, { clientX: 30, clientY: 30 });
    fireEvent.pointerUp(row, { clientX: 70, clientY: 80 });
    expect(actionMenuOf(useUi.getState())).toMatchObject({
      from: { kind: "local", name: "feature/large-history" },
      to: { kind: "commit", sha: "c500" },
    });
    // Retire the release's click-swallow the way the next interaction would.
    fireEvent.pointerDown(document.body, { clientX: 0, clientY: 0 });
    fireEvent.pointerUp(document.body, { clientX: 0, clientY: 0 });
  });

  it("shows explicit incremental loading and requests the next page", async () => {
    useRepo.setState({ graph: { ...graph, truncated: true } });
    invokeMock.mockResolvedValueOnce({ ...graph, truncated: false });
    render(<HistoryWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Load more commits" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_graph", {
        path: "/r",
        limit: 4_000,
      }),
    );
  });

  // GL-23: scrolling near the trailing load-more row should keep paging in older
  // history on its own, so long-history exploration doesn't need a click per page.
  const truncatedHistory = (length: number): RepoGraph => ({
    commits: Array.from({ length }, (_, row) =>
      commit({ id: `c${row}`, shortId: `c${row}`, summary: `commit ${row}`, row }),
    ),
    edges: [],
    laneCount: 1,
    wipLane: null,
    head: "c0",
    truncated: true,
  });
  const scrollNearBottom = (atRow = 400) => {
    const scroller = screen.getByTestId("history-scroll");
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      writable: true,
      value: atRow * compactRowHeight,
    });
    fireEvent.scroll(scroller);
    fireEvent(scroller, new Event("scrollend"));
    return scroller;
  };
  const graphCalls = () =>
    invokeMock.mock.calls.filter(([command]) => command === "commit_graph");

  it("auto-requests the next page when the trailing boundary scrolls into view", async () => {
    useRepo.setState({ graph: truncatedHistory(300), graphLimit: 2_000 });
    invokeMock.mockResolvedValueOnce({ ...truncatedHistory(300), truncated: false });

    render(<HistoryWorkspace />);
    // The top of the window is nowhere near the trailing row — nothing auto-loads.
    expect(invokeMock).not.toHaveBeenCalledWith("commit_graph", expect.anything());

    scrollNearBottom();

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_graph", { path: "/r", limit: 4_000 }),
    );
  });

  it("auto-pages one viewport plus the runway ahead of the trailing row, from the visible bottom", async () => {
    useRepo.setState({ graph: truncatedHistory(300), graphLimit: 2_000 });
    invokeMock.mockResolvedValueOnce({ ...truncatedHistory(300), truncated: false });

    render(<HistoryWorkspace />);
    // In a 10-row viewport (340px) with 301 total rows the lead is 10 + 24 = 34
    // rows, so the trigger is a visible bottom at row 266. Scrolling to row 255
    // puts the visible bottom at row 264, while 24 overscan rows already mount
    // rows through 288 — overscan alone must not page.
    scrollNearBottom(255);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(graphCalls()).toHaveLength(0);

    // Moving the visible bottom inside the threshold triggers the page load.
    scrollNearBottom(258);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_graph", { path: "/r", limit: 4_000 }),
    );
  });

  it("updates mounted commit row dates and tooltips immediately when UI language changes", async () => {
    const sampleTs = Math.floor(new Date(2024, 5, 22, 14, 35, 0).getTime() / 1000);
    useRepo.setState({
      graph: {
        commits: [commit({ id: "c1", shortId: "c1", summary: "dated commit", row: 0, timestamp: sampleTs })],
        edges: [],
        laneCount: 1,
        wipLane: null,
        head: "c1",
        truncated: false,
      },
    });

    render(<HistoryWorkspace />);
    const dateCell = screen.getByTestId("commit-date-cell");
    expect(dateCell).toHaveTextContent(formatDate(sampleTs, { locale: "en" }));
    expect(dateCell).toHaveAttribute("title", formatFullDate(sampleTs, "en"));

    await act(async () => {
      await applyLocale("zh-CN");
    });
    expect(dateCell).toHaveTextContent(formatDate(sampleTs, { locale: "zh-CN" }));
    expect(dateCell).toHaveAttribute("title", formatFullDate(sampleTs, "zh-CN"));
  });

  it("never dispatches a duplicate page request while one is already in flight", async () => {
    useRepo.setState({ graph: truncatedHistory(300), graphLimit: 2_000 });
    // The first page request hangs so loadingMoreHistory stays true across the
    // repeated near-bottom scrolls below.
    let resolveGraph: (value: RepoGraph) => void = () => {};
    invokeMock.mockImplementation((command: string) =>
      command === "commit_graph"
        ? new Promise<RepoGraph>((resolve) => {
            resolveGraph = resolve;
          })
        : Promise.resolve([]),
    );

    render(<HistoryWorkspace />);
    scrollNearBottom();
    await waitFor(() => expect(useRepo.getState().loadingMoreHistory).toBe(true));

    // Two more near-bottom scrolls while the first request is outstanding.
    scrollNearBottom();
    scrollNearBottom();
    expect(graphCalls()).toHaveLength(1);

    // Settling the in-flight page clears the flag and, since the result is no
    // longer truncated, leaves the single request as the only one dispatched.
    resolveGraph({ ...truncatedHistory(300), truncated: false });
    await waitFor(() => expect(useRepo.getState().loadingMoreHistory).toBe(false));
    expect(graphCalls()).toHaveLength(1);
  });

  it("keeps auto-paging on each near-bottom scroll while history stays truncated", async () => {
    useRepo.setState({ graph: truncatedHistory(300), graphLimit: 2_000 });
    // The first page (limit 4,000) is still truncated, so reaching the new bottom
    // pages again to limit 6,000, where the history finally completes.
    invokeMock.mockImplementation((command: string, args?: { limit?: number }) =>
      command !== "commit_graph"
        ? Promise.resolve([])
        : Promise.resolve(
            args?.limit === 4_000
              ? truncatedHistory(800)
              : { ...truncatedHistory(800), truncated: false },
          ),
    );

    render(<HistoryWorkspace />);
    scrollNearBottom(350);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_graph", { path: "/r", limit: 4_000 }),
    );
    await waitFor(() => expect(useRepo.getState().graph?.commits.length).toBe(800));

    // The window grew to 800 rows, so the old scroll spot is no longer near the
    // end — paging only resumes once the user scrolls to the new bottom.
    scrollNearBottom(850);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_graph", { path: "/r", limit: 6_000 }),
    );
  });

  it("does not auto-page when the graph is not truncated", async () => {
    useRepo.setState({
      graph: { ...truncatedHistory(300), truncated: false },
      graphLimit: 2_000,
    });

    render(<HistoryWorkspace />);
    scrollNearBottom();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(graphCalls()).toHaveLength(0);
  });

  it("does not auto-page while a search filter is active (avoids a confusing jump)", async () => {
    useRepo.setState({ graph: truncatedHistory(300), graphLimit: 2_000 });
    useUi.setState({ histSearchOpen: true, histQuery: "commit 1" });

    render(<HistoryWorkspace />);
    scrollNearBottom();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(graphCalls()).toHaveLength(0);
    // The manual fallback is still offered while filtering.
    expect(screen.getByRole("button", { name: "Load more commits" })).toBeInTheDocument();
  });

  it("does not auto-page when only a kind filter is active (empty query)", async () => {
    // `isFiltering` treats a non-"all" kind filter as filtering even with no
    // query, so the same anti-jump guard applies as for a text search.
    useRepo.setState({ graph: truncatedHistory(300), graphLimit: 2_000 });
    useUi.setState({ histFilterOpen: true, histFilter: "merges", histQuery: "" });

    render(<HistoryWorkspace />);
    scrollNearBottom();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(graphCalls()).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Load more commits" })).toBeInTheDocument();
  });

  it("reveals a commit across a virtual boundary and consumes the request", async () => {
    const commits = Array.from({ length: 1_000 }, (_, row) =>
      commit({
        id: `c${row}`,
        shortId: `c${row}`,
        summary: `commit ${row}`,
        row,
      }),
    );
    useRepo.setState({
      graph: { commits, edges: [], laneCount: 1, wipLane: null, head: "c0", truncated: false },
      revealTarget: "c700",
    });

    render(<HistoryWorkspace />);

    const scroller = screen.getByTestId("history-scroll");
    await waitFor(() => expect(useRepo.getState().revealTarget).toBeNull());
    expect(scroller.scrollTop).toBeGreaterThan(600 * compactRowHeight);
    // jsdom does not perform native scrolling/layout; dispatch through Testing
    // Library so React observes the programmatic offset set by scrollToIndex.
    fireEvent.scroll(scroller);
    await waitFor(() => expect(screen.getByText("commit 700")).toBeInTheDocument());
  });

  it("reveals a stash row without selecting its file list", async () => {
    useRepo.setState({
      stashes: [{ ...stash, oid: "s1", message: "branch stash", baseOid: "c2" }],
      revealTarget: "s1",
      selectedCommit: null,
      selectedCommits: [],
      commitFiles: [],
    });

    render(<HistoryWorkspace />);

    await waitFor(() => expect(useRepo.getState().revealTarget).toBeNull());
    expect(useRepo.getState().selectedCommit).toBeNull();
    expect(useRepo.getState().commitFiles).toEqual([]);
    expect(screen.getByText("branch stash")).toBeInTheDocument();
  });

  it("pages in more history to reveal a tip past the loaded window", async () => {
    const expanded = Array.from({ length: 400 }, (_, row) =>
      commit({ id: `c${row}`, shortId: `c${row}`, summary: `commit ${row}`, row }),
    );
    invokeMock.mockImplementation((command: string) =>
      command === "commit_graph"
        ? Promise.resolve({
            commits: expanded,
            edges: [],
            laneCount: 1,
            wipLane: null,
            head: "c0",
            truncated: false,
          })
        : Promise.resolve([]),
    );
    useRepo.setState({
      graph: {
        commits: expanded.slice(0, 200),
        edges: [],
        laneCount: 1,
        wipLane: null,
        head: "c0",
        truncated: true,
      },
      graphLimit: 2_000,
      loading: false,
      loadingMoreHistory: false,
      revealTarget: "c300",
    });

    render(<HistoryWorkspace />);

    // The target sits past the 200 loaded rows, so the reveal pages in the next
    // window instead of toasting "outside the loaded history"…
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_graph", { path: "/r", limit: 4_000 }),
    );
    // …and once the larger graph lands, the reveal resolves and is consumed.
    await waitFor(() => expect(useRepo.getState().revealTarget).toBeNull());
    fireEvent.scroll(screen.getByTestId("history-scroll"));
    await waitFor(() => expect(screen.getByText("commit 300")).toBeInTheDocument());
  });
});

describe("ColumnHandle", () => {
  it("previews graph width independently of Branch / Tag and reverts on Escape", async () => {
    useUi.getState().resetGraphColumns();
    useUi.getState().toggleGraphColumn("branchTag");
    useUi.getState().setRepoGraphWidth("/r", 210);
    render(<HistoryWorkspace />);
    const handle = screen.getByTitle("Drag to resize the graph column");
    const scroll = screen.getByTestId("history-scroll");
    const canvas = scroll.querySelector("canvas")!;
    const bitmapWidth = canvas.width;
    expect(handle.style.left).toContain("--gl-col-branchTag");
    expect(canvas.style.width).toBe("210px");
    expect(canvas.parentElement?.style.width).toBe("var(--gl-col-graph, 210px)");

    fireEvent.pointerDown(handle, { clientX: 400 });
    fireEvent.pointerMove(window, { clientX: 415 });
    fireEvent.pointerMove(window, { clientX: 450 });
    await waitFor(() => expect(scroll.style.getPropertyValue("--gl-col-graph")).toBe("260px"));
    expect(canvas.width).toBe(bitmapWidth);
    expect(useUi.getState().graphWidthsByRepo["/r"]).toBe(210);
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window, { clientX: 450 });
    expect(scroll.style.getPropertyValue("--gl-col-graph")).toBe("");
    expect(scroll.style.getPropertyValue("--gl-min-surface-w")).toBe("");
    expect(useUi.getState().graphWidthsByRepo["/r"]).toBe(210);

    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(useUi.getState().graphWidthsByRepo["/r"]).toBe(226);
    fireEvent.keyDown(handle, { key: "ArrowLeft", shiftKey: true });
    expect(useUi.getState().graphWidthsByRepo["/r"]).toBe(178);
  });
});

describe("HistoryWorkspace customizable columns", () => {
  it("reserves 220px for year and time with Author visible without saving a custom width", () => {
    useUi.getState().resetGraphColumns();
    useUi.getState().toggleGraphColumn("author");
    useUi.getState().toggleGraphDateShowTime();
    render(<HistoryWorkspace />);

    const dateCell = screen.getAllByTestId("commit-date-cell")[0]!;
    expect(dateCell).toHaveStyle({ width: "220px" });
    expect(useUi.getState().graphColumnWidths.date).toBe(128);
    act(() => useUi.getState().toggleGraphDateShowTime());
    expect(dateCell).toHaveStyle({ width: "128px" });
  });

  it("previews Author in both the header and commit cells before persisting on release", async () => {
    useUi.getState().resetGraphColumns();
    useUi.getState().toggleGraphColumn("author");
    const start = useUi.getState().graphColumnWidths.author;
    render(<HistoryWorkspace />);
    const header = screen.getByRole("columnheader", { name: "Author" });
    const cell = screen.getAllByTestId("commit-author-cell")[0]!;
    fireEvent.pointerDown(within(header).getByRole("separator"), { clientX: 500 });
    fireEvent.pointerMove(window, { clientX: 490 });
    fireEvent.pointerMove(window, { clientX: 470 });
    await waitFor(() => expect(header).toHaveStyle({ width: `${start + 30}px` }));
    expect(cell).toHaveStyle({ width: `${start + 30}px` });
    expect(useUi.getState().graphColumnWidths.author).toBe(start);
    fireEvent.pointerUp(window, { clientX: 465 });
    expect(useUi.getState().graphColumnWidths.author).toBe(start + 35);
    expect(cell).toHaveStyle({ width: `${start + 35}px` });
  });

  it("stays headerless by default, auto-reveals the sticky header when customized, and hides it on reset", () => {
    useUi.getState().resetGraphColumns();
    render(<HistoryWorkspace />);

    expect(screen.queryByTestId("graph-column-header")).not.toBeInTheDocument();
    expect(screen.getByTitle("Drag to resize the graph column")).toBeInTheDocument();

    // Open toolbar Columns popover and enable Author + SHA
    fireEvent.click(screen.getByRole("button", { name: "Customize columns" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Author" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "SHA" }));

    expect(screen.getByTestId("graph-column-header")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Author" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "SHA" })).toBeInTheDocument();

    // Hide Graph → graph resize handle disappears
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Graph" }));
    expect(screen.queryByTitle("Drag to resize the graph column")).not.toBeInTheDocument();

    // Reset → back to headerless default with Graph handle restored
    fireEvent.click(screen.getByRole("menuitem", { name: "Reset" }));
    expect(screen.queryByTestId("graph-column-header")).not.toBeInTheDocument();
    expect(screen.getByTitle("Drag to resize the graph column")).toBeInTheDocument();
  });

  it("aligns WipRow placeholders across Author/SHA and renders a Branch/Tag resize handle", () => {
    useUi.getState().resetGraphColumns();
    useUi.getState().toggleGraphColumn("branchTag");
    useUi.getState().toggleGraphColumn("author");
    useUi.getState().toggleGraphColumn("sha");
    useUi.getState().toggleGraphColumn("graph");
    useRepo.setState({
      changes: { staged: [file], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
    });

    render(<HistoryWorkspace />);

    const wipBtn = screen.getByText("WIP").closest("button")!;
    // Author and SHA placeholders ("—") render in the WIP row
    expect(wipBtn.textContent).toContain("—");
    // Full-height Branch / Tag resize handle is present while Graph handle is hidden
    expect(screen.getAllByTitle("Drag to resize Branch / Tag column").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByTitle("Drag to resize the graph column")).not.toBeInTheDocument();
  });

  it("keeps WipRow labeled and subtracts sticky-header scrollMargin from row positions", () => {
    useUi.getState().resetGraphColumns();
    useUi.getState().toggleGraphColumn("branchTag");
    useUi.getState().toggleGraphColumn("graph");
    useUi.getState().toggleGraphColumn("message");
    useUi.getState().toggleGraphColumn("date");
    useRepo.setState({
      changes: { staged: [file], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
    });

    render(<HistoryWorkspace />);

    const wipBtn = screen.getByRole("button", { name: "WIP" });
    expect(wipBtn).toHaveTextContent("WIP");
    // First row inside the surface starts at top: 0px (scrollMargin subtracted from item.start)
    expect(wipBtn).toHaveStyle({ top: "0px" });
  });

  it("shows the WIP badge in an Author-only view instead of only a placeholder dash", () => {
    useUi.getState().resetGraphColumns();
    useUi.getState().toggleGraphColumn("author");
    useUi.getState().toggleGraphColumn("graph");
    useUi.getState().toggleGraphColumn("message");
    useUi.getState().toggleGraphColumn("date");
    useRepo.setState({
      changes: { staged: [file], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
    });

    render(<HistoryWorkspace />);

    expect(screen.getByRole("button", { name: "WIP" })).toHaveTextContent("WIP");
  });

  it("updates the inline ref cap when the scroll viewport resizes horizontally", () => {
    const callbacks: ResizeObserverCallback[] = [];
    const OriginalResizeObserver = globalThis.ResizeObserver;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        callbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    try {
      useUi.getState().resetGraphColumns();
      const taggedCommit = commit({
        id: "c1",
        shortId: "c1",
        summary: "release",
        row: 0,
        refs: [
          { name: "main", kind: "branch" },
          { name: "v1.0.0", kind: "tag" },
          { name: "v1.1.0", kind: "tag" },
          { name: "v1.2.0", kind: "tag" },
          { name: "v1.3.0", kind: "tag" },
        ],
      });
      useRepo.setState({
        graph: { commits: [taggedCommit], edges: [], laneCount: 1, wipLane: null, head: "c1", truncated: false },
      });

      render(<HistoryWorkspace />);
      const scroll = screen.getByTestId("history-scroll");
      // Initial 800px viewport -> wide message column -> cap 3 (main, v1.0.0, +3).
      expect(screen.getByTestId("ref-overflow-trigger")).toHaveTextContent("+3");

      // Shrink viewport horizontally so message column drops below 320px -> cap 2 (main, +4).
      let liveWidth = 420;
      Object.defineProperty(scroll, "clientWidth", { configurable: true, get: () => liveWidth });
      act(() => {
        for (const cb of callbacks) cb([], {} as ResizeObserver);
      });
      expect(screen.getByTestId("ref-overflow-trigger")).toHaveTextContent("+4");

      // Widen back to 800px -> cap returns to 3 (main, v1.0.0, +3).
      liveWidth = 800;
      act(() => {
        for (const cb of callbacks) cb([], {} as ResizeObserver);
      });
      expect(screen.getByTestId("ref-overflow-trigger")).toHaveTextContent("+3");
    } finally {
      globalThis.ResizeObserver = OriginalResizeObserver;
    }
  });

  it("closes the overflow popover on a second click of a combined pill without history-scroll stealing focus", async () => {
    useUi.getState().resetGraphColumns();
    const multiRemoteCommit = commit({
      id: "c1",
      shortId: "c1",
      summary: "multi-remote",
      row: 0,
      refs: [
        { name: "main", kind: "branch" },
        { name: "origin/main", kind: "remote" },
        { name: "upstream/main", kind: "remote" },
        { name: "fork/main", kind: "remote" },
      ],
    });
    useRepo.setState({
      graph: { commits: [multiRemoteCommit], edges: [], laneCount: 1, wipLane: null, head: "c1", truncated: false },
    });

    render(
      <div className="gp-root">
        <HistoryWorkspace />
      </div>,
    );

    const scroll = screen.getByTestId("history-scroll");
    const pills = screen.getByTestId("ref-cluster-pills");
    const combinedPill = within(pills).getByTitle("main — local + 3 remotes in sync (click to split)");

    // First click opens the overflow popover pre-expanded for `main`.
    fireEvent.click(combinedPill);
    const dialog = await screen.findByRole("dialog", { name: "All Refs" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    // Real pointer/mouse sequence inside HistoryWorkspace: pointerdown -> mousedown
    // (which bubbles to history-scroll) -> microtask -> click. history-scroll must NOT
    // steal focus on mousedown, otherwise Base UI's focus-out closes the popover before
    // click reopens it.
    fireEvent.pointerDown(combinedPill);
    fireEvent.mouseDown(combinedPill);
    await act(async () => {});
    expect(document.activeElement).not.toBe(scroll);
    expect(screen.getByRole("dialog", { name: "All Refs" })).toBeInTheDocument();

    fireEvent.click(combinedPill);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument());

    // Clicking empty row space still focuses history-scroll for keyboard navigation.
    fireEvent.mouseDown(screen.getByText("multi-remote"));
    expect(document.activeElement).toBe(scroll);
  });
});
