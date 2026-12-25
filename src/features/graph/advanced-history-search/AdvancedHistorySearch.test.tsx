import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CommitNode, HistorySearchPage, RepoGraph } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { AdvancedHistorySearch } from "./index";
import { ADVANCED_SEARCH_LIMIT } from "./advancedSearchModel";

const realActions = {
  searchHistory: useRepo.getState().searchHistory,
  suggestTreePaths: useRepo.getState().suggestTreePaths,
  revealCommit: useRepo.getState().revealCommit,
  loadMoreHistory: useRepo.getState().loadMoreHistory,
  graphLimit: useRepo.getState().graphLimit,
};
const summaryFor = (path: string) => ({
  path,
  workdir: path,
  headBranch: "main",
  headOid: "c1",
  detached: false,
  unborn: false,
  isWorktree: false,
});
const pageWith = (id: string): HistorySearchPage => ({
  results: [{ id, shortId: id, summary: `commit ${id}`, authorName: "Ann", authorEmail: "ann@x", timestamp: 0 }],
  truncated: false,
  workTruncated: false,
});
const graphWith = (ids: string[]): RepoGraph => ({
  commits: ids.map((id) => ({ id, refs: [], authorName: "", authorEmail: "" }) as unknown as CommitNode),
  edges: [],
  laneCount: 1,
  wipLane: null,
  head: ids[0] ?? null,
  truncated: false,
});
const messageInput = () => screen.getByPlaceholderText("regex — fix|refactor") as HTMLInputElement;
const resultButton = (label: string) => screen.getByText(label).closest("button") as HTMLButtonElement;

afterEach(() => {
  vi.useRealTimers();
  // The repo store is a singleton — undo the per-test summary/graph/action
  // overrides so tests stay isolated.
  useRepo.setState({ summary: undefined, graph: null, ...realActions });
});

// The advanced panel stays mounted across repo switches and its search/reveal
// are async, so its query text and results must not survive a repository switch
// or an out-of-order response (flagged by the agent review).
describe("AdvancedHistorySearch async isolation", () => {
  const runSearch = () => {
    fireEvent.change(messageInput(), { target: { value: "fix" } });
    fireEvent.click(screen.getByRole("button", { name: "Search repository" }));
  };

  it("clears the rendered results with Clear all", async () => {
    useRepo.setState({ summary: summaryFor("/a"), searchHistory: async () => pageWith("c1") });
    render(<AdvancedHistorySearch />);
    runSearch();
    await screen.findByText("commit c1");

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.queryByText("commit c1")).not.toBeInTheDocument();
  });

  it("explains how to narrow a work-bounded partial result", async () => {
    useRepo.setState({
      summary: summaryFor("/a"),
      searchHistory: async () => ({ ...pageWith("c1"), truncated: true, workTruncated: true }),
    });
    render(<AdvancedHistorySearch />);
    runSearch();

    expect(
      await screen.findByText("Showing partial results — narrow the revision or date range."),
    ).toBeInTheDocument();
  });

  it("keeps the result-cap message when the work budget was not exhausted", async () => {
    const searchHistory = vi.fn(async () => ({ ...pageWith("c1"), truncated: true }));
    useRepo.setState({ summary: summaryFor("/a"), searchHistory });
    render(<AdvancedHistorySearch />);
    runSearch();

    // The label names the same cap the query asked for.
    expect(
      await screen.findByText(`Showing the first ${ADVANCED_SEARCH_LIMIT} matches.`),
    ).toBeInTheDocument();
    expect(searchHistory).toHaveBeenCalledWith(
      expect.objectContaining({ limit: ADVANCED_SEARCH_LIMIT }),
    );
  });

  it("describes an empty work-bounded search as a partial scan", async () => {
    useRepo.setState({
      summary: summaryFor("/a"),
      searchHistory: async () => ({ results: [], truncated: true, workTruncated: true }),
    });
    render(<AdvancedHistorySearch />);
    runSearch();

    expect(await screen.findByText("No matches in the scanned history.")).toBeInTheDocument();
    expect(screen.queryByText("No matching commits.")).not.toBeInTheDocument();
  });

  it("synchronously masks the old query and results when the repository switches", async () => {
    useRepo.setState({ summary: summaryFor("/a"), searchHistory: async () => pageWith("c1") });
    render(<AdvancedHistorySearch />);
    runSearch();
    await screen.findByText("commit c1");
    const regexMode = screen.getAllByRole("radio")[1];
    fireEvent.click(regexMode);

    // Switch repos — the controller adjusts its repo-owned session before the
    // next children commit, without waiting on an effect or an explicit rerender.
    act(() => useRepo.setState({ summary: summaryFor("/b") }));
    expect(messageInput().value).toBe("");
    expect(screen.queryByText("commit c1")).not.toBeInTheDocument();
    // Match mode was deliberately outside the old reset and remains local.
    expect(screen.getAllByRole("radio")[1]).toHaveAttribute("aria-checked", "true");
  });

  it("drops a search response that resolves after a repo switch", async () => {
    let resolveFirst: (page: HistorySearchPage) => void = () => {};
    const inFlight = new Promise<HistorySearchPage>((resolve) => (resolveFirst = resolve));
    useRepo.setState({ summary: summaryFor("/a"), searchHistory: () => inFlight });
    const { rerender } = render(<AdvancedHistorySearch />);
    runSearch(); // search against repo A, now pending

    // Repo B becomes active before the repo-A response lands.
    act(() => useRepo.setState({ summary: summaryFor("/b") }));
    rerender(<AdvancedHistorySearch />);

    // The stale repo-A response resolves — it must not render (generation guard).
    await act(async () => {
      resolveFirst(pageWith("stale"));
    });
    expect(screen.queryByText("commit stale")).not.toBeInTheDocument();
  });

  it("leaves the search button idle after a repo switch strands the old request", async () => {
    // The repo-A request never settles this session's loading flag once its
    // generation is invalidated, so the reset itself must clear the spinner —
    // otherwise the panel is stuck on "Searching…" with no way back.
    useRepo.setState({
      summary: summaryFor("/a"),
      searchHistory: () => new Promise<HistorySearchPage>(() => {}),
    });
    const { rerender } = render(<AdvancedHistorySearch />);
    runSearch();
    expect(screen.getByRole("button", { name: "Searching…" })).toBeDisabled();

    act(() => useRepo.setState({ summary: summaryFor("/b") }));
    rerender(<AdvancedHistorySearch />);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Search repository" })).toBeEnabled(),
    );
  });

  it("stops reveal paging as soon as the repository underneath it changes", async () => {
    // Reveal pages the graph in a loop; a switch mid-loop must abort it rather
    // than hunting the old repo's commit id through the new repo's history.
    const loadMoreHistory = vi.fn(async () => {
      act(() => useRepo.setState({ summary: summaryFor("/b") }));
    });
    useRepo.setState({
      summary: summaryFor("/a"),
      searchHistory: async () => pageWith("c1"),
      graph: { ...graphWith([]), truncated: true },
      loadMoreHistory,
    });
    render(<AdvancedHistorySearch />);
    runSearch();

    fireEvent.click(await screen.findByText("commit c1"));

    await waitFor(() => expect(loadMoreHistory).toHaveBeenCalledTimes(1));
    // One page ran before the switch landed; the loop must not page again, and
    // must not surface its "outside the loaded ref set" error for the old repo.
    // Let the loop take its next turn before checking it stopped.
    await act(async () => {});
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(loadMoreHistory).toHaveBeenCalledTimes(1);
  });

  it("does not repopulate results when a search resolves after Clear all", async () => {
    let resolveSearch: (page: HistorySearchPage) => void = () => {};
    const inFlight = new Promise<HistorySearchPage>((resolve) => (resolveSearch = resolve));
    useRepo.setState({ summary: summaryFor("/a"), searchHistory: () => inFlight });
    render(<AdvancedHistorySearch />);
    runSearch(); // pending; the "fix" chip makes the Clear all button available

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await act(async () => {
      resolveSearch(pageWith("stale"));
    });
    expect(screen.queryByText("commit stale")).not.toBeInTheDocument();
  });

  it("re-enables result rows when a new search supersedes an in-flight reveal", async () => {
    let finishReveal: () => void = () => {};
    useRepo.setState({
      summary: summaryFor("/a"),
      searchHistory: async () => pageWith("c1"),
      graph: graphWith(["c1"]),
      revealCommit: () => new Promise<void>((resolve) => (finishReveal = resolve)),
    });
    render(<AdvancedHistorySearch />);
    runSearch();
    await screen.findByText("commit c1");

    // Start a reveal — it awaits revealCommit and disables the rows.
    fireEvent.click(resultButton("commit c1"));
    await waitFor(() => expect(resultButton("commit c1")).toBeDisabled());

    // A new search bumps the generation, superseding the reveal.
    runSearch();
    // The superseded reveal resolves — its finally must still clear `revealing`
    // so the rows become clickable again.
    await act(async () => {
      finishReveal();
    });
    await waitFor(() => expect(resultButton("commit c1")).not.toBeDisabled());
  });

  it("an older same-id reveal does not re-enable a newer reveal's row", async () => {
    const resolvers: Array<() => void> = [];
    useRepo.setState({
      summary: summaryFor("/a"),
      searchHistory: async () => pageWith("c1"),
      graph: graphWith(["c1"]),
      revealCommit: () => new Promise<void>((resolve) => resolvers.push(resolve)),
    });
    render(<AdvancedHistorySearch />);
    runSearch();
    await screen.findByText("commit c1");

    // Reveal A for c1 (awaits revealCommit → rows disabled).
    fireEvent.click(resultButton("commit c1"));
    await waitFor(() => expect(resultButton("commit c1")).toBeDisabled());

    // Clear all invalidates reveal A and re-enables the surface.
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() => expect(screen.queryByText("commit c1")).not.toBeInTheDocument());

    // Search again (returns c1) and start reveal B for the SAME id.
    runSearch();
    await screen.findByText("commit c1");
    fireEvent.click(resultButton("commit c1"));
    await waitFor(() => expect(resultButton("commit c1")).toBeDisabled());

    // Reveal A finally settles — per-invocation ownership means it must NOT
    // clear reveal B's busy state.
    await act(async () => resolvers[0]());
    expect(resultButton("commit c1")).toBeDisabled();

    // Reveal B settles — now the row re-enables.
    await act(async () => resolvers[1]());
    await waitFor(() => expect(resultButton("commit c1")).not.toBeDisabled());
  });

  it("debounces path suggestions for 200ms and preserves input focus when they land", async () => {
    vi.useFakeTimers();
    const suggestTreePaths = vi.fn(async () => ["src/store/repo.ts"]);
    useRepo.setState({ summary: summaryFor("/a"), suggestTreePaths });
    render(<AdvancedHistorySearch />);
    const path = screen.getByPlaceholderText("src/store") as HTMLInputElement;
    path.focus();
    fireEvent.change(path, { target: { value: "repo" } });

    await act(async () => vi.advanceTimersByTimeAsync(199));
    expect(suggestTreePaths).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(1));

    expect(suggestTreePaths).toHaveBeenCalledOnce();
    expect(suggestTreePaths).toHaveBeenCalledWith("repo");
    expect(screen.getByRole("option", { name: "src/store/repo.ts" })).toBeInTheDocument();
    expect(document.activeElement).toBe(path);
  });

  it("drops an in-flight path suggestion after a repository switch", async () => {
    vi.useFakeTimers();
    let resolvePaths: (paths: string[]) => void = () => {};
    const pending = new Promise<string[]>((resolve) => (resolvePaths = resolve));
    const suggestTreePaths = vi.fn(() => pending);
    useRepo.setState({ summary: summaryFor("/a"), suggestTreePaths });
    render(<AdvancedHistorySearch />);
    const path = screen.getByPlaceholderText("src/store") as HTMLInputElement;
    fireEvent.focus(path);
    fireEvent.change(path, { target: { value: "old" } });
    await act(async () => vi.advanceTimersByTimeAsync(200));
    expect(suggestTreePaths).toHaveBeenCalledWith("old");

    act(() => useRepo.setState({ summary: summaryFor("/b") }));
    expect((screen.getByPlaceholderText("src/store") as HTMLInputElement).value).toBe("");
    await act(async () => resolvePaths(["old/repo/path.ts"]));

    expect(screen.queryByRole("option", { name: "old/repo/path.ts" })).not.toBeInTheDocument();
  });

  it("clears already-visible path suggestions synchronously on repository switch", async () => {
    vi.useFakeTimers();
    const suggestTreePaths = vi.fn(async () => ["repo-a/path.ts"]);
    useRepo.setState({ summary: summaryFor("/a"), suggestTreePaths });
    render(<AdvancedHistorySearch />);
    const path = screen.getByPlaceholderText("src/store") as HTMLInputElement;
    fireEvent.focus(path);
    fireEvent.change(path, { target: { value: "repo-a" } });
    await act(async () => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByRole("option", { name: "repo-a/path.ts" })).toBeInTheDocument();

    act(() => useRepo.setState({ summary: summaryFor("/b") }));

    expect(path.value).toBe("");
    expect(screen.queryByRole("option", { name: "repo-a/path.ts" })).not.toBeInTheDocument();
  });

  it("keeps newer path suggestions when an older request resolves last", async () => {
    vi.useFakeTimers();
    let resolveOld: (paths: string[]) => void = () => {};
    let resolveNew: (paths: string[]) => void = () => {};
    const oldPending = new Promise<string[]>((resolve) => (resolveOld = resolve));
    const newPending = new Promise<string[]>((resolve) => (resolveNew = resolve));
    const suggestTreePaths = vi.fn((filter: string) =>
      filter === "old" ? oldPending : newPending,
    );
    useRepo.setState({ summary: summaryFor("/a"), suggestTreePaths });
    render(<AdvancedHistorySearch />);
    const path = screen.getByPlaceholderText("src/store") as HTMLInputElement;
    fireEvent.focus(path);

    fireEvent.change(path, { target: { value: "old" } });
    await act(async () => vi.advanceTimersByTimeAsync(200));
    fireEvent.change(path, { target: { value: "new" } });
    await act(async () => vi.advanceTimersByTimeAsync(200));
    expect(suggestTreePaths.mock.calls).toEqual([["old"], ["new"]]);

    await act(async () => resolveNew(["new/path.ts"]));
    expect(screen.getByRole("option", { name: "new/path.ts" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "old/path.ts" })).not.toBeInTheDocument();

    await act(async () => resolveOld(["old/path.ts"]));
    expect(screen.getByRole("option", { name: "new/path.ts" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "old/path.ts" })).not.toBeInTheDocument();
  });

  it("pages with live repo state until the selected search hit can be revealed", async () => {
    const revealCommit = vi.fn(async () => {});
    const loadMoreHistory = vi.fn(async () => {
      useRepo.setState({
        graph: graphWith(["target"]),
        graphLimit: 4_000,
      });
    });
    useRepo.setState({
      summary: summaryFor("/a"),
      searchHistory: async () => pageWith("target"),
      graph: { ...graphWith(["c1"]), truncated: true },
      graphLimit: 2_000,
      loadMoreHistory,
      revealCommit,
    });
    render(<AdvancedHistorySearch />);
    runSearch();
    await screen.findByText("commit target");

    fireEvent.click(resultButton("commit target"));
    await waitFor(() => expect(revealCommit).toHaveBeenCalledWith("target"));
    expect(loadMoreHistory).toHaveBeenCalledOnce();
  });

  it("stops reveal paging when a page makes no graph-limit progress", async () => {
    const revealCommit = vi.fn(async () => {});
    const loadMoreHistory = vi.fn(async () => {});
    useRepo.setState({
      summary: summaryFor("/a"),
      searchHistory: async () => pageWith("target"),
      graph: { ...graphWith(["c1"]), truncated: true },
      graphLimit: 2_000,
      loadMoreHistory,
      revealCommit,
    });
    render(<AdvancedHistorySearch />);
    runSearch();
    await screen.findByText("commit target");

    fireEvent.click(resultButton("commit target"));
    expect(
      await screen.findByRole("alert"),
    ).toHaveTextContent("The commit is reachable in search but outside the graph's loaded ref set.");
    expect(loadMoreHistory).toHaveBeenCalledOnce();
    expect(revealCommit).not.toHaveBeenCalled();
  });

  it("caps a progressing reveal at 50 history pages", async () => {
    const revealCommit = vi.fn(async () => {});
    const loadMoreHistory = vi.fn(async () => {
      useRepo.setState((state) => ({ graphLimit: state.graphLimit + 1 }));
    });
    useRepo.setState({
      summary: summaryFor("/a"),
      searchHistory: async () => pageWith("target"),
      graph: { ...graphWith(["c1"]), truncated: true },
      graphLimit: 2_000,
      loadMoreHistory,
      revealCommit,
    });
    render(<AdvancedHistorySearch />);
    runSearch();
    await screen.findByText("commit target");

    fireEvent.click(resultButton("commit target"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(loadMoreHistory).toHaveBeenCalledTimes(50);
    expect(revealCommit).not.toHaveBeenCalled();
  });
});
