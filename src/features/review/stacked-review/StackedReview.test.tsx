// @vitest-environment jsdom
//
// Pinned to jsdom: the "evicts an offscreen diff" test asserts LRU eviction that
// hinges on the TanStack virtualizer's window position after a programmatic
// scroll. happy-dom drives scroll measurement/timing differently, leaving file-0
// un-evicted, so this one file keeps the faithful engine (GL-242).
import { act, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileChange, FileDiff } from "@/lib/api";
import { useRepo, type RepoState } from "@/store/repo";
import { useAcpAgents } from "@/store/acpAgents";
import { centerViewInputOf, deriveCenterView } from "@/store/centerView";
import { useUi, type ReviewNote } from "@/store/ui";
import { AiActionScopeKind } from "@/features/agents/ai-actions";
import { DiffWhitespace, FileListView } from "@/lib/ui";
import { MAX_CONCURRENT_DIFFS } from "@/hooks/useLazyDiffs";
import { installMockResizeObserver } from "@/test/mockResizeObserver";
import { MAX_CACHED_STACKED_DIFFS } from "./loading/useStackedDiffs";
import { StackedReview } from "./StackedReview";

// Virtualizer navigation goes selection → setTimeout(0) → scrollToIndex →
// TanStack re-render before the target header exists in the DOM. On a
// contended CI box that chain can outlive Testing Library's default 1s async
// timeout (vitest's testTimeout is already 15s for the same reason), so give
// every findBy/waitFor in this file matching headroom. Vitest isolates each
// file's environment, so this does not leak into other test files.
configure({ asyncUtilTimeout: 10_000 });

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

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
const rectDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "getBoundingClientRect",
);
const scrollHeightDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollHeight",
);
const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");

// jsdom has no layout engine. Give the stacked virtualizer a real viewport and
// measurable rows so tests exercise the same bounded window as the app. The
// scroller height is a variable so one test can widen the visible window.
let scrollerHeight = 400;
beforeAll(() => {
  const rect = (height: number): DOMRect =>
    ({
      height,
      width: 800,
      top: 0,
      left: 0,
      right: 800,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      return this.getAttribute("data-testid") === "stacked-review-scroll" ? scrollerHeight : 22;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get() {
      return 800;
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
  Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
    configurable: true,
    value(this: HTMLElement) {
      return rect(this.getAttribute("data-testid") === "stacked-review-scroll" ? scrollerHeight : 22);
    },
  });
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get() {
      if (this.getAttribute("data-testid") !== "stacked-review-scroll") return 0;
      return Number.parseFloat((this.lastElementChild as HTMLElement | null)?.style.height ?? "0");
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

// A scroll leaves TanStack's scroll observer holding a ~150ms debounce timer
// (it uses the fallback timer, not the native scrollend event, and does not
// cancel it on unmount). If that timer fires after Vitest tears down this
// file's jsdom environment it throws `window is not defined` from React,
// failing the run as an unhandled error even though every test passed. Flush it
// inside act() while the environment still exists so nothing survives teardown.
afterEach(async () => {
  scrollerHeight = 400;
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
});

afterAll(() => {
  for (const [property, descriptor] of [
    ["offsetHeight", offsetHeightDescriptor],
    ["offsetWidth", offsetWidthDescriptor],
    ["clientHeight", clientHeightDescriptor],
    ["clientWidth", clientWidthDescriptor],
    ["getBoundingClientRect", rectDescriptor],
    ["scrollHeight", scrollHeightDescriptor],
    ["scrollTo", scrollToDescriptor],
  ] as const) {
    if (descriptor) {
      Object.defineProperty(HTMLElement.prototype, property, descriptor);
    } else {
      Reflect.deleteProperty(HTMLElement.prototype, property);
    }
  }
});

const file = (path: string, add: number, del: number): FileChange => ({
  path,
  status: "M",
  add,
  del,
  binary: false,
});

const diffFor = (path: string): FileDiff => ({
  path,
  status: "M",
  add: 1,
  del: 0,
  binary: false,
  truncated: false,
  hunks: [
    {
      header: "@@ -1 +1 @@",
      lines: [{ kind: "add", oldNo: null, newNo: 1, content: `diff of ${path}` }],
    },
  ],
});

const diffWithLines = (path: string, count: number): FileDiff => ({
  ...diffFor(path),
  add: count,
  hunks: [
    {
      header: `@@ -1 +1,${count} @@`,
      lines: Array.from({ length: count }, (_, index) => ({
        kind: "add" as const,
        oldNo: null,
        newNo: index + 1,
        content: `${path} line ${index + 1}`,
      })),
    },
  ],
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
    if (command === "commit_files") {
      // A small source file plus a lockfile-sized generated file.
      return Promise.resolve([file("src/small.ts", 10, 2), file("bun.lock", 5_000, 4_000)]);
    }
    if (command === "commit_file_diff") {
      return Promise.resolve(diffFor(args.file as string));
    }
    return Promise.resolve([]);
  });
  useRepo.setState({
    summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
    selectedFile: null,
    fileSelectionRequestId: 0,
  });
  useAcpAgents.setState({
    agents: [],
    loading: false,
    error: null,
    loadAgents: vi.fn(async () => {}),
  });
  useUi.setState({
    stackedReview: { kind: "commit", oid: "c1", title: "Reviewing c1" },
    reviewNotes: [],
    fileListView: FileListView.Path,
    aiActions: null,
  });
});

// The virtualizer fixtures render 200–1,000 files; ~2s locally, but 18–24s on
// the shared CI box when several frontend suites run at once, past the global
// 15s `testTimeout`. A hung test still fails — at 60s.
describe("StackedReview — progressive load + collapse", { timeout: 60_000 }, () => {
  it("bounds mounted rows and fetches only files in the virtual window", async () => {
    // 200 files × 250 changed lines represents the ticket's 50k-line fixture.
    const manyFiles = Array.from({ length: 200 }, (_, index) =>
      file(`src/file-${index}.ts`, 250, 0),
    );
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") return Promise.resolve(manyFiles);
      if (command === "commit_file_diff") {
        return Promise.resolve(diffWithLines(args.file as string, 250));
      }
      return Promise.resolve([]);
    });

    const { container } = render(<StackedReview />);
    await screen.findByText("file-0.ts");
    await waitFor(() =>
      expect(
        invokeMock.mock.calls.filter(([command]) => command === "commit_file_diff").length,
      ).toBeGreaterThan(0),
    );

    const fetches = invokeMock.mock.calls.filter(([command]) => command === "commit_file_diff");
    expect(fetches.length).toBeLessThan(100);
    expect(container.querySelectorAll("[data-index]").length).toBeLessThan(100);
    expect(screen.queryByText("file-199.ts")).not.toBeInTheDocument();
    expect(container.querySelector("[data-file-path]")?.className).not.toContain(
      "backdrop-blur",
    );

    const scroll = screen.getByTestId("stacked-review-scroll");
    act(() => {
      scroll.scrollTop = 200;
      scroll.dispatchEvent(new Event("scroll"));
    });
    const breadcrumb = await screen.findByTestId("stacked-file-breadcrumb");
    expect(breadcrumb).toHaveTextContent("src/file-0.ts");
    expect(breadcrumb.className).not.toContain("backdrop-blur");

    // The breadcrumb stands in for the old sticky header: clicking it collapses
    // the file the reviewer is inside and lands back on its header row.
    fireEvent.click(breadcrumb);
    await waitFor(() =>
      expect(container.querySelector('[data-file-path="src/file-0.ts"]')).toHaveAttribute(
        "aria-expanded",
        "false",
      ),
    );
    expect(container.textContent).not.toContain("src/file-0.ts line 1");
  });

  it("navigates an offscreen selected file through the virtualizer", async () => {
    const manyFiles = Array.from({ length: 1_000 }, (_, index) =>
      file(`src/file-${index}.ts`, 1, 0),
    );
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") return Promise.resolve(manyFiles);
      if (command === "commit_file_diff") return Promise.resolve(diffFor(args.file as string));
      return Promise.resolve([]);
    });

    render(<StackedReview />);
    await screen.findByText("file-0.ts");
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_file_diff", {
        path: "/r",
        oid: "c1",
        file: "src/file-0.ts",
        full: false,
        whitespace: "none",
        wholeFile: null,
      }),
    );
    const fileZeroCalls = () =>
      invokeMock.mock.calls.filter(
        ([command, args]) =>
          command === "commit_file_diff" &&
          (args as Record<string, unknown>).file === "src/file-0.ts",
      ).length;
    const initialFileZeroCalls = fileZeroCalls();

    act(() => {
      useRepo.setState({
        selectedFile: { path: "src/file-900.ts", source: "commit" },
        fileSelectionRequestId: 1,
      });
    });

    const scroll = screen.getByTestId("stacked-review-scroll");
    await waitFor(() => expect(scroll.scrollTop).toBeGreaterThan(0));
    expect(await screen.findByText("file-900.ts")).toBeInTheDocument();
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_file_diff", {
        path: "/r",
        oid: "c1",
        file: "src/file-900.ts",
        full: false,
        whitespace: "none",
        wholeFile: null,
      }),
    );

    // A manual scroll does not change selection. Re-selecting the same row in
    // the panel raises a new request id and must navigate back to its header.
    act(() => {
      scroll.scrollTop = 0;
      scroll.dispatchEvent(new Event("scroll"));
    });
    expect(scroll.scrollTop).toBe(0);
    act(() => {
      useRepo.setState({
        selectedFile: { path: "src/file-900.ts", source: "commit" },
        fileSelectionRequestId: 2,
      });
    });
    await waitFor(() => expect(scroll.scrollTop).toBeGreaterThan(0));

    // The two distant windows exceed the 24-file cache cap. Returning to the
    // first file re-fetches its size-preserving placeholder instead of keeping
    // every visited diff in memory forever.
    act(() => {
      useRepo.setState({
        selectedFile: { path: "src/file-0.ts", source: "commit" },
        fileSelectionRequestId: 3,
      });
    });
    await screen.findByText("file-0.ts");
    await waitFor(() => expect(fileZeroCalls()).toBeGreaterThan(initialFileZeroCalls));
  });

  it("evicts an offscreen diff that settles after the viewport has moved", async () => {
    // Eviction is FIFO over cached keys and only runs while the cache is over
    // the cap, so a stale entry can survive whenever fewer than
    // MAX_CACHED_STACKED_DIFFS rows are visible — and then the late arrival
    // (the newest key) is not the one evicted. Make the visible window larger
    // than the cap so the only offscreen entry when the late diff lands is the
    // late diff itself; the assertion below is then about the policy, not
    // about which promise happened to settle in the same batch.
    scrollerHeight = 800;
    const manyFiles = Array.from({ length: 1_000 }, (_, index) =>
      file(`src/file-${index}.ts`, 1, 0),
    );
    const lateFileZero = deferred<FileDiff>();
    let fileZeroCalls = 0;
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") return Promise.resolve(manyFiles);
      if (command === "commit_file_diff") {
        const path = args.file as string;
        if (path === "src/file-0.ts" && ++fileZeroCalls === 1) {
          return lateFileZero.promise;
        }
        return Promise.resolve(diffFor(path));
      }
      return Promise.resolve([]);
    });

    render(<StackedReview />);
    await waitFor(() => expect(fileZeroCalls).toBe(1));

    act(() => {
      useRepo.setState({
        selectedFile: { path: "src/file-900.ts", source: "commit" },
        fileSelectionRequestId: 1,
      });
    });
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_file_diff", {
        path: "/r",
        oid: "c1",
        file: "src/file-900.ts",
        full: false,
        whitespace: "none",
        wholeFile: null,
      }),
    );
    await waitFor(() =>
      expect(
        invokeMock.mock.calls.filter(([command]) => command === "commit_file_diff").length,
      ).toBeGreaterThan(MAX_CACHED_STACKED_DIFFS),
    );

    // Let the new viewport's fetches drain (the mocks settle in microtasks; a
    // macrotask boundary flushes every pump/finally chain) so the cache holds
    // exactly the visible rows when the late diff lands.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await act(async () => {
      lateFileZero.resolve(diffFor("src/file-0.ts"));
      await lateFileZero.promise;
      // The `lib/api` invoke wrapper settles one microtask after the transport.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    act(() => {
      useRepo.setState({
        selectedFile: { path: "src/file-0.ts", source: "commit" },
        fileSelectionRequestId: 2,
      });
    });
    await waitFor(() => expect(fileZeroCalls).toBe(2));
  });

  it("fetches a range review through the range file-list and file-diff commands", async () => {
    useUi.setState({
      stackedReview: {
        kind: "range",
        base: "base",
        head: "head",
        title: "Reviewing base..head",
      },
    });
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "diff_range") return Promise.resolve([file("src/range.ts", 3, 1)]);
      if (command === "diff_range_file") return Promise.resolve(diffFor(args.file as string));
      return Promise.resolve([]);
    });

    render(<StackedReview />);

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("diff_range", {
        path: "/r",
        base: "base",
        head: "head",
      }),
    );
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("diff_range_file", {
        path: "/r",
        base: "base",
        head: "head",
        file: "src/range.ts",
        full: false,
        whitespace: "none",
        wholeFile: null,
      }),
    );
    expect(invokeMock).not.toHaveBeenCalledWith("commit_files", expect.anything());
  });

  it("streams small files and starts large/generated files collapsed", async () => {
    // Syntax highlighting splits diff content across token <span>s, so assert on
    // the rejoined textContent rather than a single matching text node.
    const { container } = render(<StackedReview />);

    // The small file's diff streams into its section without waiting for the
    // whole list to resolve (progressive load, not all-or-nothing).
    await waitFor(() =>
      expect(container.textContent).toContain("diff of src/small.ts"),
    );

    // The lockfile section exists but starts collapsed: its body is not rendered
    // and — crucially — its diff was never fetched.
    expect(screen.getByText("bun.lock")).toBeInTheDocument();
    expect(container.textContent).not.toContain("diff of bun.lock");
    expect(invokeMock).not.toHaveBeenCalledWith("commit_file_diff", {
      path: "/r",
      oid: "c1",
      file: "bun.lock",
      full: false,
      whitespace: "none",
      wholeFile: null,
    });

    // Expanding it lazily fetches and renders the diff on demand.
    fireEvent.click(screen.getByText("bun.lock"));
    await waitFor(() => expect(container.textContent).toContain("diff of bun.lock"));
    expect(invokeMock).toHaveBeenCalledWith("commit_file_diff", {
      path: "/r",
      oid: "c1",
      file: "bun.lock",
      full: false,
      whitespace: "none",
      wholeFile: null,
    });
  });

  it("opens AI actions for this commit with short description preselected", async () => {
    render(<StackedReview />);
    await screen.findByText("small.ts");
    fireEvent.click(screen.getByRole("button", { name: "AI actions" }));
    expect(useUi.getState().aiActions).toEqual({
      kind: AiActionScopeKind.Commits,
      commits: ["c1"],
      action: "short",
    });
  });

  it("offers 'show full diff' on a truncated diff and re-fetches uncapped", async () => {
    const diffWith = (marker: string, truncated: boolean): FileDiff => ({
      path: "src/big.ts",
      status: "M",
      add: 1,
      del: 0,
      binary: false,
      truncated,
      hunks: [
        { header: "@@ -1 +1 @@", lines: [{ kind: "add", oldNo: null, newNo: 1, content: marker }] },
      ],
    });
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") return Promise.resolve([file("src/big.ts", 100, 0)]);
      if (command === "commit_file_diff") {
        return Promise.resolve(
          args.full ? diffWith("FULLDIFFMARKER", false) : diffWith("CAPPEDDIFFMARKER", true),
        );
      }
      return Promise.resolve([]);
    });

    const { container } = render(<StackedReview />);

    // The (small, open) file streams in capped, with the truncation notice.
    await waitFor(() => expect(container.textContent).toContain("CAPPEDDIFFMARKER"));
    const showFull = screen.getByRole("button", { name: "Show full diff" });

    // Showing full re-keys the fetch (path:full) to bypass the cap and renders it.
    fireEvent.click(showFull);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_file_diff", {
        path: "/r",
        oid: "c1",
        file: "src/big.ts",
        full: true,
        whitespace: "none",
        wholeFile: null,
      }),
    );
    await waitFor(() => expect(container.textContent).toContain("FULLDIFFMARKER"));
  });
});

// The notes surface key and the file-list fetch must derive from the SAME
// `stackedReview` arm: each kind fetches through its own command and attaches
// notes to that arm's surface key (observable via the HandToAgentBar count), so
// a note seeded on any other arm's key never shows against the rendered diff.
describe("StackedReview — notes surface and file list share the review arm", () => {
  const note = (surface: string): ReviewNote => ({
    id: `${surface}#src/a.ts#R1-R1`,
    surface,
    file: "src/a.ts",
    side: "R",
    line: 1,
    fromRef: "R1",
    toRef: "R1",
    lineRef: "R1",
    code: "line",
    body: "a note",
  });

  it("commit: fetches commit_files and attaches notes to commit:<oid>", async () => {
    useUi.setState({ stackedReview: { kind: "commit", oid: "c1", title: "Reviewing c1" } });
    useUi.setState({ reviewNotes: [note("commit:c1"), note("range:base..head")] });
    invokeMock.mockImplementation((command: string) => {
      if (command === "commit_files") return Promise.resolve([file("src/a.ts", 1, 0)]);
      return Promise.resolve([]);
    });

    render(<StackedReview />);

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_files", { path: "/r", oid: "c1" }),
    );
    expect(screen.getByText("Hand to agent")).toBeInTheDocument();
    // Only the note on this arm's surface counts — not the range-arm note.
    expect(screen.getByText(/1 comment/)).toBeInTheDocument();
  });

  it("commit: includes an untracked stash file from commit_files", async () => {
    invokeMock.mockImplementation((command: string) => {
      if (command === "commit_files") {
        return Promise.resolve([
          file("src/a.ts", 1, 0),
          { path: "src/new.test.ts", status: "U" as const, add: 8, del: 0, binary: false },
        ]);
      }
      return Promise.resolve(diffFor("src/a.ts"));
    });

    render(<StackedReview />);

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_files", { path: "/r", oid: "c1" }),
    );
    expect(await screen.findByText("new.test.ts")).toBeInTheDocument();
    expect(screen.getByText("Untracked")).toBeInTheDocument();
  });

  it("range: fetches diff_range and attaches notes to range:<base>..<head>", async () => {
    useUi.setState({
      stackedReview: { kind: "range", base: "base", head: "head", title: "Reviewing base..head" },
    });
    useUi.setState({ reviewNotes: [note("range:base..head"), note("commit:head")] });
    invokeMock.mockImplementation((command: string) => {
      if (command === "diff_range") return Promise.resolve([file("src/a.ts", 1, 0)]);
      return Promise.resolve([]);
    });

    render(<StackedReview />);

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("diff_range", {
        path: "/r",
        base: "base",
        head: "head",
      }),
    );
    expect(screen.getByText("Hand to agent")).toBeInTheDocument();
    expect(screen.getByText(/1 comment/)).toBeInTheDocument();
  });

  it("selection: fetches selection_diff and attaches notes to selection:<sorted oids>", async () => {
    // Commits deliberately out of order: the surface key sorts them, so the
    // same pick keeps its notes across a refresh that reorders it.
    useUi.setState({
      stackedReview: { kind: "selection", commits: ["c2", "c1"], title: "Reviewing 2 commits" },
    });
    useUi.setState({ reviewNotes: [note("selection:c1,c2"), note("commit:c2")] });
    invokeMock.mockImplementation((command: string) => {
      if (command === "selection_diff") return Promise.resolve([file("src/a.ts", 1, 0)]);
      return Promise.resolve([]);
    });

    render(<StackedReview />);

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("selection_diff", {
        path: "/r",
        oids: ["c2", "c1"],
      }),
    );
    expect(screen.getByText("Hand to agent")).toBeInTheDocument();
    expect(screen.getByText(/1 comment/)).toBeInTheDocument();
  });
});

describe("StackedReview — back to graph", () => {  it("clears the open file so 'Graph' returns to the graph, not the single-file review", async () => {
    // Reproduce the reported flow: a committed file was open (single-file
    // review) before "review all". The center-pane dispatcher checks
    // `stackedReview` before `selectedFile`, so closing the stacked review
    // alone would resurface the single-file review instead of the graph.
    useRepo.setState({ selectedFile: { path: "src/small.ts", source: "commit" } });

    render(<StackedReview />);
    await screen.findByText("small.ts");

    fireEvent.click(screen.getByRole("button", { name: /graph/i }));

    // Both must be cleared so the dispatcher falls through to the graph.
    expect(useUi.getState().stackedReview).toBeNull();
    expect(useRepo.getState().selectedFile).toBeNull();
  });

  it("returns to the graph when the review was raised over a file view", async () => {
    // A stash's "View changes" opened while a repository file was showing.
    useRepo.setState({
      fileView: { path: "README.md" } as unknown as RepoState["fileView"],
      compare: null,
      fileHistory: null,
      operation: null,
    });
    useUi.setState({ leftTab: "history" });

    render(<StackedReview />);
    await screen.findByText("small.ts");
    fireEvent.click(screen.getByRole("button", { name: /graph/i }));

    expect(deriveCenterView(centerViewInputOf(useRepo.getState(), useUi.getState()))).toBe(
      "history",
    );
  });

  it("returns to the commit graph on Escape and shows the Esc hint on Graph", async () => {
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") return Promise.resolve([file("src/small.ts", 10, 2)]);
      if (command === "commit_file_diff") return Promise.resolve(diffFor(args.file as string));
      return Promise.resolve([]);
    });

    render(<StackedReview />);
    await screen.findByText("small.ts");

    const graphBtn = screen.getByRole("button", { name: /graph/i });
    expect(graphBtn).toHaveAttribute("title", "Back to commit graph (Esc)");
    expect(graphBtn.querySelector("kbd")?.textContent).toBe("Esc");

    // Stands down while an overlay owns Escape.
    useUi.setState({ settingsOpen: true });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(useUi.getState().stackedReview).not.toBeNull();

    useUi.setState({ settingsOpen: false });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(deriveCenterView(centerViewInputOf(useRepo.getState(), useUi.getState()))).toBe(
      "history",
    );
  });
});

describe("StackedReview — file list failure", () => {
  it("shows the read error with Retry instead of 'No changes.', and Retry reloads", async () => {
    let fail = true;
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") {
        return fail
          ? Promise.reject(new Error("object not found"))
          : Promise.resolve([file("src/small.ts", 10, 2)]);
      }
      if (command === "commit_file_diff") return Promise.resolve(diffFor(args.file as string));
      return Promise.resolve([]);
    });

    render(<StackedReview />);
    expect(await screen.findByText("Couldn't load changes")).toBeInTheDocument();
    expect(screen.getByText(/object not found/)).toBeInTheDocument();
    expect(screen.queryByText("No changes.")).toBeNull();

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("small.ts")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load changes")).toBeNull();
  });
});

describe("StackedReview — Path/Tree section order", () => {
  // Backend (diff) order deliberately interleaves directories so Path and Tree
  // order visibly differ.
  const backendOrder = ["z.ts", "src/b.ts", "a/y.ts", "src/a.ts"];
  const headerOrder = (container: HTMLElement) =>
    [...container.querySelectorAll("[data-file-path]")].map((el) =>
      el.getAttribute("data-file-path"),
    );

  beforeEach(() => {
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") {
        return Promise.resolve(backendOrder.map((path) => file(path, 1, 0)));
      }
      if (command === "commit_file_diff") return Promise.resolve(diffFor(args.file as string));
      return Promise.resolve([]);
    });
  });

  it("keeps the backend/diff order in Path mode", async () => {
    useUi.setState({ fileListView: FileListView.Path });
    const { container } = render(<StackedReview />);
    await screen.findByText("z.ts");
    expect(headerOrder(container)).toEqual(backendOrder);
  });

  it("groups sections by directory in Tree mode, matching the tree file list", async () => {
    useUi.setState({ fileListView: FileListView.Tree });
    const { container } = render(<StackedReview />);
    await screen.findByText("y.ts");
    // dirs before files, both alphabetical, depth-first — same as treeOrderedFiles.
    expect(headerOrder(container)).toEqual(["a/y.ts", "src/a.ts", "src/b.ts", "z.ts"]);
  });
});

describe("StackedReview — diffWhitespace invalidation", () => {
  afterEach(() => {
    useUi.setState({ diffWhitespace: DiffWhitespace.None });
  });

  it("drops cached diffs and refetches visible files with the new whitespace mode", async () => {
    useUi.setState({ diffWhitespace: DiffWhitespace.None });
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") return Promise.resolve([file("src/small.ts", 2, 0)]);
      if (command === "commit_file_diff") {
        const ws = String(args.whitespace ?? "none");
        return Promise.resolve({
          ...diffFor(args.file as string),
          hunks: [
            {
              header: "@@ -1 +1 @@",
              lines: [{ kind: "add", oldNo: null, newNo: 1, content: `stacked_ws_${ws}` }],
            },
          ],
        });
      }
      return Promise.resolve([]);
    });

    render(<StackedReview />);
    await screen.findByText("stacked_ws_none");

    act(() => {
      useUi.getState().setDiffWhitespace(DiffWhitespace.All);
    });

    await screen.findByText("stacked_ws_all");
    expect(invokeMock).toHaveBeenCalledWith(
      "commit_file_diff",
      expect.objectContaining({ file: "src/small.ts", whitespace: "all" }),
    );
  });

  it("compacts Graph and moves whitespace and AI actions into overflow at 340px", async () => {
    const observer = installMockResizeObserver();
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") return Promise.resolve([file("src/small.ts", 10, 2)]);
      if (command === "commit_file_diff") return Promise.resolve(diffFor(args.file as string));
      return Promise.resolve([]);
    });

    try {
      const { container } = render(<StackedReview />);
      await screen.findByText("small.ts");

      const header = container.querySelector("main")!.firstElementChild!;
      observer.resize(header, 340);

      expect(screen.queryByRole("combobox")).toBeNull();
      expect(screen.queryByRole("button", { name: "AI actions" })).toBeNull();
      expect(screen.getByRole("button", { name: "Back to commit graph (Esc)" })).toHaveTextContent("");

      const overflowTrigger = screen.getByRole("button", { name: "More actions" });
      fireEvent.click(overflowTrigger);
      expect(screen.getByRole("combobox")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "AI actions" })).toBeInTheDocument();

      // Escape restores focus to the trigger.
      screen.getByRole("button", { name: "AI actions" }).focus();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "More actions" })).toBeNull();
      await waitFor(() => expect(overflowTrigger).toHaveFocus());

      // Activating AI actions from inside overflow closes the popover and moves focus
      // to the persistent trigger before opening the modal so focus-trap restoration
      // and Escape work cleanly.
      fireEvent.click(overflowTrigger);
      const aiBtn = screen.getByRole("button", { name: "AI actions" });
      aiBtn.focus();
      fireEvent.click(aiBtn);
      expect(screen.queryByRole("dialog", { name: "More actions" })).toBeNull();
      expect(document.activeElement).toBe(overflowTrigger);
      expect(useUi.getState().aiActions).not.toBeNull();

      const modalEscape = vi.fn();
      window.addEventListener("keydown", modalEscape);
      try {
        fireEvent.keyDown(document, { key: "Escape" });
        expect(modalEscape).toHaveBeenCalledTimes(1);
      } finally {
        window.removeEventListener("keydown", modalEscape);
      }

      // Widening restores inline controls.
      observer.resize(header, 800);
      expect(screen.queryByRole("button", { name: "More actions" })).toBeNull();
      expect(screen.getByRole("combobox")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "AI actions" })).toBeInTheDocument();
    } finally {
      observer.restore();
    }
  });
});

describe("StackedReview — hunk navigation", { timeout: 60_000 }, () => {
  const hunkedDiff = (path: string): FileDiff => ({
    ...diffFor(path),
    add: 121,
    hunks: [
      {
        header: `@@ -1,120 +1,120 @@ ${path}`,
        lines: Array.from({ length: 120 }, (_, i) => ({
          kind: "add" as const,
          oldNo: null,
          newNo: i + 1,
          content: `${path} hunk0 line${i}`,
        })),
      },
      {
        header: `@@ -200 +200 @@ ${path}`,
        lines: [{ kind: "add" as const, oldNo: null, newNo: 200, content: `${path} hunk1 line0` }],
      },
    ],
  });

  it("steps through hunks in file order and wraps across files with buttons and keyboard", async () => {
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") {
        return Promise.resolve([file("src/a.ts", 121, 0), file("src/b.ts", 121, 0)]);
      }
      if (command === "commit_file_diff") return Promise.resolve(hunkedDiff(args.file as string));
      return Promise.resolve([]);
    });

    const { container } = render(<StackedReview />);
    await screen.findByText("a.ts");
    await waitFor(() => expect(container.textContent).toContain("src/a.ts hunk0 line0"));
    const scroll = screen.getByTestId("stacked-review-scroll");

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    expect(container.textContent).toContain("src/a.ts hunk0 line0");

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("src/a.ts hunk1 line0"));
    expect(scroll.scrollTop).toBeGreaterThan(0);

    // The last hunk sits at the end of the file, so the next file enters the
    // viewport and loads; once loaded it becomes the next hunk target.
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_file_diff", {
        path: "/r",
        oid: "c1",
        file: "src/b.ts",
        full: false,
        whitespace: "none",
        wholeFile: null,
      }),
    );
    await waitFor(() => expect(container.textContent).toContain("src/b.ts hunk0 line0"));

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("src/b.ts hunk0 line0"));

    fireEvent.keyDown(window, { code: "ArrowDown", altKey: true });
    await waitFor(() => expect(container.textContent).toContain("src/b.ts hunk1 line0"));

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("src/a.ts hunk0 line0"));

    fireEvent.keyDown(window, { code: "ArrowUp", altKey: true });
    await waitFor(() => expect(container.textContent).toContain("src/b.ts hunk1 line0"));
  });

  it("loads an unloaded offscreen file when stepping into it and lands on its last hunk", async () => {
    const manyFiles = Array.from({ length: 30 }, (_, i) =>
      file(`src/f${String(i).padStart(2, "0")}.ts`, 121, 0),
    );
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") return Promise.resolve(manyFiles);
      if (command === "commit_file_diff") return Promise.resolve(hunkedDiff(args.file as string));
      return Promise.resolve([]);
    });

    const { container } = render(<StackedReview />);
    await screen.findByText("f00.ts");
    await waitFor(() => expect(container.textContent).toContain("src/f00.ts hunk0 line0"));
    // src/f29.ts sits far beyond the virtual overscan window and has not been fetched yet.
    expect(invokeMock).not.toHaveBeenCalledWith(
      "commit_file_diff",
      expect.objectContaining({ file: "src/f29.ts" }),
    );

    // Stepping backward from the start jumps to the last file (unloaded),
    // triggers its fetch, and settles on its last hunk.
    fireEvent.click(screen.getByRole("button", { name: "Previous difference" }));
    await waitFor(() => expect(container.textContent).toContain("src/f29.ts hunk1 line0"));
  });

  it("cancels a pending unloaded-file jump when the user selects another file in the sidebar", async () => {
    const manyFiles = Array.from({ length: 30 }, (_, i) =>
      file(`src/f${String(i).padStart(2, "0")}.ts`, 121, 0),
    );
    let resolveLastDiff: ((diff: FileDiff) => void) | null = null;
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") return Promise.resolve(manyFiles);
      if (command === "commit_file_diff") {
        const target = args.file as string;
        if (target === "src/f29.ts") {
          return new Promise<FileDiff>((resolve) => {
            resolveLastDiff = resolve;
          });
        }
        return Promise.resolve(hunkedDiff(target));
      }
      return Promise.resolve([]);
    });

    const { container } = render(<StackedReview />);
    await screen.findByText("f00.ts");
    await waitFor(() => expect(container.textContent).toContain("src/f00.ts hunk0 line0"));

    // Start a pending jump to unloaded src/f29.ts; its fetch stays deferred.
    fireEvent.click(screen.getByRole("button", { name: "Previous difference" }));
    await waitFor(() => expect(resolveLastDiff).not.toBeNull());

    // Before src/f29.ts settles, the user selects src/f00.ts in the sidebar.
    act(() => {
      useRepo.setState((s) => ({
        selectedFile: { path: "src/f00.ts", source: "commit" },
        fileSelectionRequestId: s.fileSelectionRequestId + 1,
      }));
    });
    await waitFor(() => expect(container.textContent).toContain("src/f00.ts hunk0 line0"));

    // Now the deferred fetch for src/f29.ts resolves — it must not yank the
    // viewport back to src/f29.ts.
    await act(async () => {
      resolveLastDiff?.(hunkedDiff("src/f29.ts"));
      await Promise.resolve();
    });
    expect(container.textContent).toContain("src/f00.ts hunk0 line0");
    expect(container.textContent).not.toContain("src/f29.ts hunk1 line0");
  });

  it("re-anchors navigation to a sidebar-selected file after navigating in an earlier file", async () => {
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") {
        return Promise.resolve([
          file("src/a.ts", 121, 0),
          file("src/b.ts", 121, 0),
          file("src/c.ts", 121, 0),
        ]);
      }
      if (command === "commit_file_diff") return Promise.resolve(hunkedDiff(args.file as string));
      return Promise.resolve([]);
    });

    const { container } = render(<StackedReview />);
    await screen.findByText("a.ts");
    await waitFor(() => expect(container.textContent).toContain("src/a.ts hunk0 line0"));

    // Navigate inside src/a.ts first.
    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    expect(container.textContent).toContain("src/a.ts hunk0 line0");

    // Select src/c.ts in the sidebar, then press Next: must advance into src/c.ts, not src/a.ts hunk1.
    act(() => {
      useRepo.setState((s) => ({
        selectedFile: { path: "src/c.ts", source: "commit" },
        fileSelectionRequestId: s.fileSelectionRequestId + 1,
      }));
    });
    await waitFor(() => expect(container.textContent).toContain("src/c.ts hunk0 line0"));

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("src/c.ts hunk0 line0"));
    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("src/c.ts hunk1 line0"));
  });

  it("queues rapid steps while an unloaded file is fetching so its hunks are not skipped", async () => {
    const manyFiles = Array.from({ length: 30 }, (_, i) =>
      file(`src/f${String(i).padStart(2, "0")}.ts`, 121, 0),
    );
    let resolveLastDiff: ((diff: FileDiff) => void) | null = null;
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") return Promise.resolve(manyFiles);
      if (command === "commit_file_diff") {
        const target = args.file as string;
        if (target === "src/f29.ts") {
          return new Promise<FileDiff>((resolve) => {
            resolveLastDiff = resolve;
          });
        }
        return Promise.resolve(hunkedDiff(target));
      }
      return Promise.resolve([]);
    });

    const { container } = render(<StackedReview />);
    await screen.findByText("f00.ts");
    await waitFor(() => expect(container.textContent).toContain("src/f00.ts hunk0 line0"));

    // Press Previous twice rapidly while src/f29.ts (2 hunks) is still fetching:
    // first Previous targets f29 hunk1, queued second Previous must land on f29 hunk0.
    fireEvent.click(screen.getByRole("button", { name: "Previous difference" }));
    await waitFor(() => expect(resolveLastDiff).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Previous difference" }));

    await act(async () => {
      resolveLastDiff?.(hunkedDiff("src/f29.ts"));
      await Promise.resolve();
    });
    await waitFor(() => expect(container.textContent).toContain("src/f29.ts hunk0 line0"));
  });

  it("anchors initial navigation when Review All opens with a file already selected", async () => {
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") {
        return Promise.resolve([
          file("src/a.ts", 121, 0),
          file("src/b.ts", 121, 0),
          file("src/c.ts", 121, 0),
        ]);
      }
      if (command === "commit_file_diff") return Promise.resolve(hunkedDiff(args.file as string));
      return Promise.resolve([]);
    });
    useRepo.setState({ selectedFile: { path: "src/c.ts", source: "commit" } });

    const { container } = render(<StackedReview />);
    await waitFor(() => expect(container.textContent).toContain("src/a.ts hunk0 line0"));

    // First Next must jump into the initially selected src/c.ts, not stay on src/a.ts.
    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("src/c.ts hunk0 line0"));
    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("src/c.ts hunk1 line0"));
  });

  it("retains a queued pending navigation target across scroll-away when concurrency is saturated", async () => {
    const manyFiles = Array.from({ length: 30 }, (_, i) =>
      file(`src/f${String(i).padStart(2, "0")}.ts`, 121, 0),
    );
    const pendingInFlight: Array<() => void> = [];
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") return Promise.resolve(manyFiles);
      if (command === "commit_file_diff") {
        const target = args.file as string;
        if (target !== "src/f29.ts" && pendingInFlight.length < MAX_CONCURRENT_DIFFS) {
          return new Promise<FileDiff>((resolve) => {
            pendingInFlight.push(() => resolve(hunkedDiff(target)));
          });
        }
        return Promise.resolve(hunkedDiff(target));
      }
      return Promise.resolve([]);
    });

    const { container } = render(<StackedReview />);
    await screen.findByText("f00.ts");
    await waitFor(() => expect(pendingInFlight).toHaveLength(MAX_CONCURRENT_DIFFS));
    const scroll = screen.getByTestId("stacked-review-scroll");

    // Step backward while all concurrency slots are occupied so src/f29.ts stays queued.
    fireEvent.click(screen.getByRole("button", { name: "Previous difference" }));
    scroll.scrollTo({ top: 0 });
    expect(invokeMock).not.toHaveBeenCalledWith("commit_file_diff", expect.objectContaining({ file: "src/f29.ts" }));
    await act(async () => {
      pendingInFlight.forEach((finish) => finish());
      await Promise.resolve();
    });
    await waitFor(() => expect(container.textContent).toContain("src/f29.ts hunk1 line0"));
  });

  it("does not replay an old hunk scroll request when collapsing and re-expanding a file", async () => {
    invokeMock.mockImplementation((command: string, args: Record<string, unknown>) => {
      if (command === "commit_files") {
        return Promise.resolve([file("src/a.ts", 121, 0), file("src/b.ts", 121, 0)]);
      }
      if (command === "commit_file_diff") return Promise.resolve(hunkedDiff(args.file as string));
      return Promise.resolve([]);
    });

    const { container } = render(<StackedReview />);
    await waitFor(() => expect(container.textContent).toContain("src/a.ts hunk0 line0"));
    const scroll = screen.getByTestId("stacked-review-scroll");

    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    fireEvent.click(screen.getByRole("button", { name: "Next difference" }));
    await waitFor(() => expect(container.textContent).toContain("src/a.ts hunk1 line0"));

    // Scroll back to top, collapse and re-expand src/a.ts: must stay at top, not jump back to hunk1.
    scroll.scrollTo({ top: 0 });
    await waitFor(() => expect(container.textContent).toContain("src/a.ts hunk0 line0"));
    fireEvent.click(screen.getByText("a.ts"));
    fireEvent.click(screen.getByText("a.ts"));
    await waitFor(() => expect(container.textContent).toContain("src/a.ts hunk0 line0"));
    expect(scroll.scrollTop).toBe(0);
  });
});
