import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppearanceMenu } from "@/components/chrome/AppearanceMenu";
import type { DiffLine, FileDiff } from "@/lib/api";
import {
  ChangesView,
  FileListSort,
  FileListView,
  StagingGroupBy,
  StagingOrder,
  TrackedOrder,
} from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { ReviewWorkspace } from "./ReviewWorkspace";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

// Load the lazy Markdown chunk up front: on a busy CI machine its first import
// can take longer than the async queries wait.
beforeAll(async () => {
  await import("@/components/ui/MarkdownRenderer");
});

// jsdom has no layout, so feed TanStack Virtual a viewport (the scroll element)
// and a measured height per row; otherwise the window degenerates to 0-height
// rows and the assertion is meaningless.
beforeAll(() => {
  const isScroll = (el: HTMLElement) =>
    el.getAttribute("data-testid") === "review-unified-scroll" ||
    el.getAttribute("data-testid") === "review-split-scroll";
  const rect = (height: number, width = 600): DOMRect =>
    ({
      height,
      width,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;

  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      return isScroll(this) ? 400 : 19;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get() {
      return 600;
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
      if (this.hasAttribute("data-index")) return rect(19);
      if (isScroll(this)) return rect(400);
      return rect(0, 0);
    },
  });
});

const bigDiff = (lines: number): FileDiff => ({
  path: "src/huge.ts",
  status: "M",
  add: lines,
  del: 0,
  binary: false,
  truncated: false,
  hunks: [
    {
      header: "@@ -1 +1 @@",
      lines: Array.from(
        { length: lines },
        (_, i): DiffLine => ({ kind: "add", oldNo: null, newNo: i + 1, content: `line ${i}` }),
      ),
    },
  ],
});

beforeEach(() => {
  useRepo.setState({ fileDiff: bigDiff(4_000), diffLoading: false });
  useUi.setState({
    fileListView: FileListView.Path,
    changesView: ChangesView.Staging,
    fileListSort: FileListSort.Path,
    stagingGroupBy: StagingGroupBy.StagedUnstaged,
    stagingOrder: StagingOrder.UnstagedFirst,
    trackedOrder: TrackedOrder.TrackedFirst,
    collapsedStagingSections: {},
  });
});

describe("ReviewWorkspace — virtualized diff", () => {
  it("mounts only a bounded window of rows for a large diff", () => {
    const { container } = render(<ReviewWorkspace />);
    const mounted = container.querySelectorAll("[data-index]").length;
    expect(mounted).toBeGreaterThan(0);
    // A 400px viewport over 19px rows fits ~21 rows; with overscan the window
    // stays far below the 4,000 changed lines.
    expect(mounted).toBeLessThan(200);
  });

  // Generous timeout: blew the 5s default under CI load (see the sibling note
  // in PrCommentsMarkdown.test.tsx) — correct, just slow on a starved runner.
  it("offers 'show full diff' on a truncated diff and re-fetches uncapped", { timeout: 15000 }, async () => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({ ...bigDiff(30), truncated: false });
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      selectedCommit: "c1",
      selectedFile: { path: "src/huge.ts", source: "commit" },
      fileDiff: { ...bigDiff(30), truncated: true },
      diffLoading: false,
    });

    render(<ReviewWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Show full diff" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("commit_file_diff", {
        path: "/r",
        oid: "c1",
        file: "src/huge.ts",
        full: true,
        whitespace: "none",
        wholeFile: false,
      }),
    );
    await waitFor(() => expect(useRepo.getState().fileDiff?.truncated).toBe(false));
  });

  it("stages a working diff hunk through the repo store action", () => {
    const applyHunk = vi.fn(async () => {});
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      selectedFile: { path: "src/huge.ts", source: "unstaged" },
      fileDiff: bigDiff(3),
      diffLoading: false,
      applyHunk,
    });

    render(<ReviewWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Stage hunk" }));

    expect(applyHunk).toHaveBeenCalledWith(
      "src/huge.ts",
      false,
      0,
      "@@ -1 +1 @@",
      "+line 0\n+line 1\n+line 2",
    );
  });

  it("discards an unstaged hunk only after confirming", () => {
    const discardHunk = vi.fn(async () => {});
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      selectedFile: { path: "src/huge.ts", source: "unstaged" },
      fileDiff: bigDiff(2),
      diffLoading: false,
      discardHunk,
    });
    render(<ReviewWorkspace />);

    fireEvent.click(screen.getByRole("button", { name: "Discard hunk" }));
    expect(discardHunk).not.toHaveBeenCalled();
    useUi.getState().confirm!.onConfirm();
    useUi.setState({ confirm: null });
    expect(discardHunk).toHaveBeenCalledWith("src/huge.ts", 0, "@@ -1 +1 @@", "+line 0\n+line 1");
  });

  it.each([
    ["a staged hunk", "staged", "M"],
    ["a new file, which it would delete", "unstaged", "A"],
  ] as const)("does not offer to discard %s", (_, source, status) => {
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      selectedFile: { path: "src/huge.ts", source },
      fileDiff: { ...bigDiff(2), status },
      diffLoading: false,
    });
    render(<ReviewWorkspace />);
    expect(screen.getByRole("button", { name: /^(Stage|Unstage) hunk$/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Discard hunk" })).not.toBeInTheDocument();
  });

  it("does not expose patch staging for guarded advanced files", () => {
    const applyHunk = vi.fn(async () => {});
    const applyLine = vi.fn(async () => {});
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      selectedFile: { path: "docs/hidden.txt", source: "unstaged" },
      fileDiff: { ...bigDiff(3), path: "docs/hidden.txt" },
      diffLoading: false,
      changes: {
        staged: [],
        unstaged: [{ path: "docs/hidden.txt", status: "M", add: 3, del: 0, binary: false }],
        conflicted: [],
        advanced: {
          submodules: [],
          lfs: { detected: false, installed: null, issues: [] },
          sparseCheckout: { enabled: true, patterns: ["/*", "!/*/", "/src/"], truncated: false },
        },
      },
      applyHunk,
      applyLine,
    });

    render(<ReviewWorkspace />);

    expect(screen.queryByRole("button", { name: "Stage hunk" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stage line" })).not.toBeInTheDocument();
  });

  it("stages a changed line through the repo store action", () => {
    const applyLine = vi.fn(async () => {});
    const fileDiff = bigDiff(3);
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      selectedFile: { path: "src/huge.ts", source: "unstaged" },
      fileDiff,
      diffLoading: false,
      applyLine,
    });

    render(<ReviewWorkspace />);
    fireEvent.click(screen.getAllByRole("button", { name: "Stage line" })[0]);

    expect(applyLine).toHaveBeenCalledWith("src/huge.ts", false, 0, 0, fileDiff.hunks[0].lines[0]);
  });

  it("unstages a changed line from a staged diff through the repo store action", () => {
    const applyLine = vi.fn(async () => {});
    const fileDiff = bigDiff(3);
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      selectedFile: { path: "src/huge.ts", source: "staged" },
      fileDiff,
      diffLoading: false,
      applyLine,
    });

    render(<ReviewWorkspace />);
    fireEvent.click(screen.getAllByRole("button", { name: "Unstage line" })[0]);

    expect(applyLine).toHaveBeenCalledWith("src/huge.ts", true, 0, 0, fileDiff.hunks[0].lines[0]);
  });

  it("hides the Unified/Split toggle and shows the binary card for a binary file", () => {
    useRepo.setState({
      fileDiff: { path: "docs/spec.pdf", status: "A", add: 0, del: 0, binary: true, truncated: false, hunks: [] },
      diffLoading: false,
    });
    render(<ReviewWorkspace />);
    // The toggle is meaningless for a binary file (renders a card, not hunks).
    expect(screen.queryByRole("button", { name: "Unified" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Split" })).not.toBeInTheDocument();
    expect(screen.getByText("PDF document")).toBeInTheDocument();
  });

  it("offers Code/Preview only for markdown files and renders the blob as markdown", async () => {
    const source = "# Hello\n\nSome **body** text.";
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({
      base64: btoa(String.fromCharCode(...new TextEncoder().encode(source))),
      size: source.length,
      truncated: false,
    });
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      selectedCommit: "c1",
      selectedFile: { path: "docs/guide.md", source: "commit" },
      fileDiff: { ...bigDiff(3), path: "docs/guide.md", newOid: "beef" },
      diffLoading: false,
    });

    render(<ReviewWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    // Committed diff reads the new-side blob by oid; the raw-diff layout toggle
    // hides while the rendered preview replaces the diff.
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "read_binary_blob",
        expect.objectContaining({ path: "/r", oid: "beef", file: null }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Hello" })).toBeInTheDocument(),
    );
    expect(screen.queryByRole("button", { name: "Unified" })).not.toBeInTheDocument();

    // Back to Code: the diff rows return, the preview goes away.
    fireEvent.click(screen.getByRole("button", { name: "Code" }));
    expect(screen.queryByRole("heading", { name: "Hello" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unified" })).toBeInTheDocument();
  });

  it("reads the working tree by path when previewing an unstaged markdown diff", async () => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({ base64: btoa("# WT"), size: 4, truncated: false });
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      selectedFile: { path: "README.md", source: "unstaged" },
      // Even with a reported oid, the worktree side must be read from disk —
      // libgit2's computed hash need not exist in the ODB.
      fileDiff: { ...bigDiff(3), path: "README.md", newOid: "cafe" },
      diffLoading: false,
    });

    render(<ReviewWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "read_binary_blob",
        expect.objectContaining({ path: "/r", oid: null, file: "README.md" }),
      ),
    );
    await waitFor(() => expect(screen.getByRole("heading", { name: "WT" })).toBeInTheDocument());
  });

  it("hides the Code/Preview toggle for non-markdown files", () => {
    useRepo.setState({ fileDiff: bigDiff(3), diffLoading: false });
    render(<ReviewWorkspace />);
    expect(screen.queryByRole("button", { name: "Preview" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Code" })).not.toBeInTheDocument();
  });

  it("stages a changed line from split view", () => {
    const applyLine = vi.fn(async () => {});
    const fileDiff = bigDiff(3);
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      selectedFile: { path: "src/huge.ts", source: "unstaged" },
      fileDiff,
      diffLoading: false,
      applyLine,
    });

    render(<ReviewWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Stage line" })[0]);

    expect(applyLine).toHaveBeenCalledWith("src/huge.ts", false, 0, 0, fileDiff.hunks[0].lines[0]);
  });

  it("unstages a changed line from split view", () => {
    const applyLine = vi.fn(async () => {});
    const fileDiff = bigDiff(3);
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
      selectedFile: { path: "src/huge.ts", source: "staged" },
      fileDiff,
      diffLoading: false,
      applyLine,
    });

    render(<ReviewWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Unstage line" })[0]);

    expect(applyLine).toHaveBeenCalledWith("src/huge.ts", true, 0, 0, fileDiff.hunks[0].lines[0]);
  });
});

// The layout preference and the Esc exit (issue #687). The layout lives in the
// ui store so it survives remounts and restarts; Esc reuses whatever callback
// the header's back button would run.
describe("ReviewWorkspace — persisted layout & Esc", () => {
  it("keeps the chosen layout across a remount", () => {
    try {
      useUi.setState({ diffMode: "unified" });
      const { unmount } = render(<ReviewWorkspace />);
      expect(screen.getByTestId("review-unified-scroll")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Split" }));
      expect(useUi.getState().diffMode).toBe("split");
      expect(screen.getByTestId("review-split-scroll")).toBeInTheDocument();
      unmount();

      // Reopening the review (a fresh mount) picks up the persisted choice.
      render(<ReviewWorkspace />);
      expect(screen.getByTestId("review-split-scroll")).toBeInTheDocument();
    } finally {
      useUi.setState({ diffMode: "unified" });
    }
  });

  it("returns the way the back button does when Escape is pressed", () => {
    const onBack = vi.fn();
    render(<ReviewWorkspace onBack={onBack} />);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("falls back to clearing the selection when no back route is wired", () => {
    const clearSelectedFile = vi.fn();
    useRepo.setState({ clearSelectedFile });
    render(<ReviewWorkspace />);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(clearSelectedFile).toHaveBeenCalledTimes(1);
  });

  it("stands down while an overlay owns the keyboard", () => {
    const onBack = vi.fn();
    useUi.setState({ settingsOpen: true });
    try {
      render(<ReviewWorkspace onBack={onBack} />);
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(onBack).not.toHaveBeenCalled();
    } finally {
      useUi.setState({ settingsOpen: false });
    }
  });

  it("lets an open local menu (Appearance) claim Escape before backing out", () => {
    const onBack = vi.fn();
    render(
      <>
        <AppearanceMenu />
        <ReviewWorkspace onBack={onBack} />
      </>,
    );

    fireEvent.click(screen.getByLabelText("Appearance: Auto"));
    expect(screen.getByRole("menu")).toBeInTheDocument();

    // First Escape closes only the Appearance menu; the diff stays open.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(onBack).not.toHaveBeenCalled();

    // Second Escape backs out of the diff workspace.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("leaves Escape to text entry and the terminal", () => {
    const onBack = vi.fn();
    render(<ReviewWorkspace onBack={onBack} />);

    const input = document.createElement("input");
    document.body.appendChild(input);
    const terminal = document.createElement("div");
    terminal.setAttribute("data-terminal-host", "");
    const termTextarea = document.createElement("textarea");
    terminal.appendChild(termTextarea);
    document.body.appendChild(terminal);
    try {
      fireEvent.keyDown(input, { key: "Escape" });
      fireEvent.keyDown(termTextarea, { key: "Escape" });
      expect(onBack).not.toHaveBeenCalled();

      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(onBack).toHaveBeenCalledTimes(1);
    } finally {
      input.remove();
      terminal.remove();
    }
  });
});

// The Edit button hands the file to the Files-tab editor (issue #687 item 3):
// hidden for binary diffs, disabled with the read-only reason on a remote
// repository, otherwise a one-click route into that file's edit session.
describe("ReviewWorkspace — edit button", () => {
  const localSummary = {
    path: "/r",
    workdir: "/r",
    headBranch: "main",
    headOid: "c1",
    detached: false,
    unborn: false,
    isWorktree: false,
  };
  const remoteSummary = { ...localSummary, path: "ssh://devbox/srv/app", workdir: "ssh://devbox/srv/app" };

  it("keeps a dirty draft on cancelled Escape and restores the layout on Done", async () => {
    const refresh = vi.spyOn(useRepo.getState(), "refresh").mockResolvedValue(true);
    useRepo.setState({
      summary: localSummary, fileView: null, fileDiff: bigDiff(2),
      selectedFile: { path: "src/huge.ts", source: "unstaged" },
    });
    useUi.setState({ diffMode: "unified", confirm: null });
    invokeMock.mockImplementation(async (cmd) => cmd === "index_file_text" ? "index" :
      { text: "disk", size: 4, binary: false, truncated: false, expectedState: "s1" });
    render(<ReviewWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const editor = await screen.findByRole("textbox");
    expect(useRepo.getState().fileView?.baseline).toBe("index");
    fireEvent.change(editor, { target: { value: "draft" } });
    fireEvent.keyDown(editor, { key: "Escape" });
    expect(useUi.getState().confirm).toBeTruthy();
    useUi.setState({ confirm: null });
    expect(editor).toHaveValue("draft");
    fireEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect(editor).toHaveValue("disk");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(useUi.getState().diffMode).toBe("unified");
    refresh.mockRestore();
  });

  it("opens staged files in the standalone editor", () => {
    const openRepoFile = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({
      summary: localSummary,
      selectedFile: { path: "src/huge.ts", source: "staged" },
      openRepoFile,
    });

    render(<ReviewWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));

    expect(openRepoFile).toHaveBeenCalledWith("src/huge.ts", true);
  });

  it("hides Edit for a binary diff", () => {
    useRepo.setState({
      summary: localSummary,
      selectedFile: { path: "logo.png", source: "unstaged" },
      fileDiff: { ...bigDiff(3), binary: true },
    });

    render(<ReviewWorkspace />);
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("disables Edit on a remote repository with the read-only reason", () => {
    useRepo.setState({
      summary: remoteSummary,
      selectedFile: { path: "src/huge.ts", source: "unstaged" },
    });

    render(<ReviewWorkspace />);
    const edit = screen.getByRole("button", { name: "Edit" });
    expect(edit).toBeDisabled();
    expect(edit).toHaveAccessibleDescription("Files in a remote repository open read-only");
  });

  it("disables Edit for a deleted working-tree file with the deleted reason", () => {
    useRepo.setState({
      summary: localSummary,
      selectedFile: { path: "src/gone.ts", source: "unstaged" },
      fileDiff: { ...bigDiff(3), path: "src/gone.ts", status: "D" },
      changes: {
        ...useRepo.getState().changes,
        staged: [],
        unstaged: [{ path: "src/gone.ts", status: "D", add: 0, del: 3, binary: false }],
        conflicted: [],
      },
    });

    render(<ReviewWorkspace />);
    const edit = screen.getByRole("button", { name: "Edit" });
    expect(edit).toBeDisabled();
    expect(edit).toHaveAccessibleDescription("Deleted files can't be edited");
  });

  it("waits for the path probe, then enables Edit for a historical deletion present on disk (even if omitted from repoFiles)", async () => {
    const openRepoFile = vi.fn().mockResolvedValue(undefined);
    let resolveInitial!: (v: unknown) => void;
    let callCount = 0;
    invokeMock.mockReset();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "repo_file_text") {
        callCount += 1;
        if (callCount === 1) return new Promise((r) => (resolveInitial = r));
        return Promise.resolve({ text: "x", size: 10, truncated: false, binary: false });
      }
      return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
    });
    useRepo.setState({
      summary: localSummary,
      selectedFile: { path: "src/restored-ignored.log", source: "commit" },
      fileDiff: { ...bigDiff(3), path: "src/restored-ignored.log", status: "D" },
      // Even an untruncated listing omits gitignored files — Edit must rely on the direct path probe.
      repoFiles: { files: ["src/other.ts"], truncated: false, loading: false, error: null },
      openRepoFile,
    });

    render(<ReviewWorkspace />);
    const edit = screen.getByRole("button", { name: "Edit" });
    // Disabled while the path probe is still in flight.
    expect(edit).toBeDisabled();
    expect(invokeMock).toHaveBeenCalledWith("repo_file_text", {
      path: "/r",
      file: "src/restored-ignored.log",
      maxBytes: 8000,
    });

    resolveInitial({ text: "x", size: 10, truncated: false, binary: false });
    await waitFor(() => expect(edit).not.toBeDisabled());
    fireEvent.click(edit);
    await waitFor(() => expect(openRepoFile).toHaveBeenCalledWith("src/restored-ignored.log", true));
  });

  it("invalidates a prior present result when changes refresh and handles unwatched deletion on click without leaving the diff", async () => {
    const openRepoFile = vi.fn().mockResolvedValue(undefined);
    const resolvers: Array<(v: unknown) => void> = [];
    let failNextMissing = false;
    invokeMock.mockReset();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "repo_file_text") {
        if (failNextMissing) {
          return Promise.reject({ kind: "git", code: "fileMissing", message: "missing" });
        }
        return new Promise((r) => resolvers.push(r));
      }
      return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
    });
    useRepo.setState({
      summary: localSummary,
      selectedFile: { path: "src/ignored.log", source: "commit" },
      fileDiff: { ...bigDiff(3), path: "src/ignored.log", status: "D" },
      openRepoFile,
    });

    render(<ReviewWorkspace />);
    const edit = screen.getByRole("button", { name: "Edit" });
    resolvers.shift()?.({ text: "ok", size: 2, truncated: false, binary: false });
    await waitFor(() => expect(edit).not.toBeDisabled());

    // A worktree refresh immediately invalidates the stale present result while re-probing.
    useRepo.setState((s) => ({ changes: { ...s.changes } }));
    await waitFor(() => expect(edit).toBeDisabled());
    resolvers.shift()?.({ text: "ok", size: 2, truncated: false, binary: false });
    await waitFor(() => expect(edit).not.toBeDisabled());

    // File disappears without triggering a watcher refresh; clicking Edit re-checks and stays on the diff.
    failNextMissing = true;
    fireEvent.click(edit);
    await waitFor(() => expect(edit).toHaveAccessibleDescription("Deleted files can't be edited"));
    expect(edit).toBeDisabled();
    expect(openRepoFile).not.toHaveBeenCalled();
  });

  it("cancels a pending Edit if the review unmounts before verification resolves", async () => {
    const openRepoFile = vi.fn().mockResolvedValue(undefined);
    const resolvers: Array<(v: unknown) => void> = [];
    invokeMock.mockReset();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "repo_file_text") return new Promise((r) => resolvers.push(r));
      return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
    });
    useRepo.setState({
      summary: localSummary,
      selectedFile: { path: "src/delayed.ts", source: "commit" },
      fileDiff: { ...bigDiff(3), path: "src/delayed.ts", status: "M" },
      openRepoFile,
    });

    const { unmount } = render(<ReviewWorkspace />);
    const edit = screen.getByRole("button", { name: "Edit" });
    resolvers.shift()?.({ text: "ok", size: 2, truncated: false, binary: false });
    await waitFor(() => expect(edit).not.toBeDisabled());

    fireEvent.click(edit);
    unmount();
    resolvers.shift()?.({ text: "ok", size: 2, truncated: false, binary: false });
    await Promise.resolve();
    await Promise.resolve();
    expect(openRepoFile).not.toHaveBeenCalled();
  });

  it("keeps Edit disabled with a read error (not deleted) on non-fileMissing probe failures", async () => {
    invokeMock.mockReset();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "repo_file_text") {
        return Promise.reject({ kind: "git", message: "permission denied" });
      }
      return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
    });
    useRepo.setState({
      summary: localSummary,
      selectedFile: { path: "src/unreadable.ts", source: "commit" },
      fileDiff: { ...bigDiff(3), path: "src/unreadable.ts", status: "M" },
    });

    render(<ReviewWorkspace />);
    const edit = screen.getByRole("button", { name: "Edit" });
    await waitFor(() => expect(edit).toHaveAccessibleDescription("Couldn't read this file."));
    expect(edit).toBeDisabled();
  });

  it("keeps Edit disabled for a historical modification when the path probe reports missing", async () => {
    invokeMock.mockReset();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "repo_file_text") {
        return Promise.reject({ kind: "git", code: "fileMissing", message: "missing" });
      }
      return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
    });
    useRepo.setState({
      summary: localSummary,
      selectedFile: { path: "src/removed-later.ts", source: "commit" },
      fileDiff: { ...bigDiff(3), path: "src/removed-later.ts", status: "M" },
      repoFiles: null,
    });

    render(<ReviewWorkspace />);
    const edit = screen.getByRole("button", { name: "Edit" });
    expect(edit).toBeDisabled();
    await waitFor(() => expect(edit).toHaveAccessibleDescription("Deleted files can't be edited"));
    expect(edit).toBeDisabled();
  });

  it("stands down on Escape when a modal dialog outside useUi is mounted (e.g. SshPromptDialog)", () => {
    const onBack = vi.fn();
    useRepo.setState({
      summary: localSummary,
      selectedFile: { path: "src/app.ts", source: "unstaged" },
      fileDiff: { ...bigDiff(3), path: "src/app.ts", status: "M" },
    });

    const { rerender } = render(
      <>
        <ReviewWorkspace onBack={onBack} />
        <div role="dialog" aria-modal="true">
          <button type="button">Trust and connect</button>
        </div>
      </>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Trust and connect" }), { key: "Escape" });
    expect(onBack).not.toHaveBeenCalled();

    rerender(<ReviewWorkspace onBack={onBack} />);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("skips the ReviewWorkspace disk probe when delegating to IncludeReview", async () => {
    invokeMock.mockReset();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "working_file_differences") {
        return Promise.resolve({
          diff: { ...bigDiff(2), path: "src/deleted.ts", status: "D" },
          differences: [],
          wholeFile: false,
        });
      }
      return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
    });
    useUi.setState({ changesView: "include" });
    useRepo.setState({
      summary: localSummary,
      changes: {
        ...useRepo.getState().changes,
        staged: [{ path: "src/deleted.ts", status: "D", add: 0, del: 2, binary: false }],
        unstaged: [],
      },
      selectedFile: { path: "src/deleted.ts", source: "staged" },
      fileDiff: { ...bigDiff(2), path: "src/deleted.ts", status: "D" },
    });

    render(<ReviewWorkspace onBack={() => {}} />);
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("working_file_differences", expect.anything()));
    expect(invokeMock).not.toHaveBeenCalledWith("repo_file_text", expect.anything());
  });

  it("disables hunk and line staging with an explanation while ignore-whitespace is active and re-enables on none", () => {
    useUi.setState({ diffMode: "unified", changesView: "staging", diffWhitespace: "all" });
    useRepo.setState({
      summary: localSummary,
      selectedFile: { path: "src/huge.ts", source: "unstaged" },
      fileDiff: bigDiff(3),
      diffLoading: false,
    });

    const { rerender } = render(<ReviewWorkspace />);
    expect(
      screen.getByText("Turn off ignore whitespace to stage hunks or lines"),
    ).toBeInTheDocument();
    const hunkBtn = screen.getByRole("button", { name: "Unavailable" });
    expect(hunkBtn).toBeDisabled();
    expect(hunkBtn).toHaveAttribute(
      "title",
      "Turn off ignore whitespace to stage hunks or lines",
    );
    expect(screen.queryByRole("button", { name: "Stage line" })).toBeNull();

    act(() => {
      useUi.setState({ diffWhitespace: "none" });
    });
    rerender(<ReviewWorkspace />);
    expect(screen.queryByText("Turn off ignore whitespace to stage hunks or lines")).toBeNull();
    expect(screen.getByRole("button", { name: "Stage hunk" })).toBeEnabled();
    expect(screen.getAllByRole("button", { name: "Stage line" }).length).toBeGreaterThan(0);
  });

  it("shows one footer that loads the full diff first when whitespace is ignored too", () => {
    useUi.setState({ diffMode: "unified", changesView: "staging", diffWhitespace: "all", diffWholeFile: true });
    try {
      useRepo.setState({
        summary: localSummary,
        selectedFile: { path: "src/huge.ts", source: "unstaged" },
        fileDiff: { ...bigDiff(3), truncated: true },
        diffLoading: false,
      });
      render(<ReviewWorkspace />);
      const footer = screen.getByTestId("review-status-footer");
      expect(footer).toHaveTextContent(/20,000-line limit.*Turn off ignore whitespace.*Large diff truncated/);
      expect(footer.querySelectorAll("button")).toHaveLength(1);
      expect(footer.querySelector("button")).toHaveTextContent("Show full diff");
      expect(
        screen.getByTestId("review-unified-scroll").compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    } finally {
      useUi.setState({ diffWhitespace: "none", diffWholeFile: false });
    }
  });

  it("names the split sides after the staged file, not the selected commit", () => {
    useUi.setState({ diffMode: "split", changesView: "staging" });
    try {
      useRepo.setState({
        summary: localSummary,
        selectedCommit: "abcdef0123",
        selectedFile: { path: "src/huge.ts", source: "staged" },
        fileDiff: bigDiff(3),
        diffLoading: false,
      });
      render(<ReviewWorkspace />);
      expect(screen.getByTestId("split-sides")).toHaveTextContent(/HEAD.*Staged\+3$/);
      expect(screen.queryByText("abcdef0")).toBeNull();
    } finally {
      useUi.setState({ diffMode: "unified" });
      useRepo.setState({ selectedCommit: null });
    }
  });

  it("toggles Changes / Full file, hides hunk headers, dims context, and shows staging & fallback notices", async () => {
    try {
      const wholeDiff = {
        path: "src/app.ts",
        status: "M" as const,
        add: 1,
        del: 0,
        binary: false,
        truncated: false,
        wholeFile: true,
        hunks: [
          {
            header: "@@ -1,3 +1,4 @@",
            lines: [
              { kind: "ctx" as const, oldNo: 1, newNo: 1, content: "const a = 1;" },
              { kind: "add" as const, oldNo: null, newNo: 2, content: "const b = 2;" },
            ],
          },
        ],
      };
      invokeMock.mockImplementation((cmd: string, args?: { wholeFile?: boolean }) => {
        if (cmd === "file_diff") {
          return Promise.resolve({ ...wholeDiff, wholeFile: !!args?.wholeFile });
        }
        return Promise.resolve(null);
      });
      useUi.setState({ diffMode: "unified", changesView: "staging", diffWhitespace: "none", diffWholeFile: false });
      useRepo.setState({
        summary: localSummary,
        selectedFile: { path: "src/app.ts", source: "unstaged" },
        fileDiff: { ...wholeDiff, wholeFile: false },
        fileDiffFull: false,
        diffLoading: false,
      });

      const { container } = render(<ReviewWorkspace />);
      expect(screen.getByText("@@ -1,3 +1,4 @@")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Full file" }));

      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith("file_diff", {
          path: "/r",
          file: "src/app.ts",
          staged: false,
          full: null,
          whitespace: "none",
          wholeFile: true,
        }),
      );
      await waitFor(() => expect(screen.queryByText("@@ -1,3 +1,4 @@")).not.toBeInTheDocument());
      expect(screen.getByText("Hunk and line staging is available in Changes mode.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Stage line" })).toBeNull();
      expect(container.querySelector("span.opacity-75")?.textContent).toBe("const a = 1;");

      // Fallback banner when Full file was requested but backend fell back to hunks (>20k lines).
      act(() => {
        useRepo.setState({ fileDiff: { ...wholeDiff, wholeFile: false } });
      });
      expect(screen.getByText(/20,000-line limit/)).toBeInTheDocument();
    } finally {
      useUi.setState({ diffWholeFile: false });
    }
  });

  it("hides Changes / Full file toggle for binary files and Markdown preview", () => {
    useUi.setState({ diffMode: "unified", changesView: "staging", diffWholeFile: false });
    useRepo.setState({
      summary: localSummary,
      selectedFile: { path: "img.png", source: "commit" },
      fileDiff: {
        path: "img.png",
        status: "M",
        add: 0,
        del: 0,
        binary: true,
        truncated: false,
        hunks: [],
      },
      diffLoading: false,
    });
    const { rerender } = render(<ReviewWorkspace />);
    expect(screen.queryByRole("button", { name: "Full file" })).toBeNull();

    act(() => {
      useRepo.setState({
        selectedFile: { path: "README.md", source: "commit" },
        fileDiff: {
          path: "README.md",
          status: "M",
          add: 1,
          del: 0,
          binary: false,
          truncated: false,
          hunks: [{ header: "@@ -1 +1,2 @@", lines: [{ kind: "add", oldNo: null, newNo: 1, content: "# Hi" }] }],
        },
      });
    });
    rerender(<ReviewWorkspace />);
    expect(screen.getByRole("button", { name: "Full file" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.queryByRole("button", { name: "Full file" })).toBeNull();
  });
});

describe("ReviewWorkspace — partial-stage diff side switcher", () => {
  const twoSidedChanges = {
    staged: [{ path: "src/app.ts", status: "M" as const, add: 1, del: 0, binary: false }],
    unstaged: [{ path: "src/app.ts", status: "M" as const, add: 1, del: 0, binary: false }],
    conflicted: [],
    advanced: {
      submodules: [],
      lfs: { detected: false, installed: null, issues: [] },
      sparseCheckout: { enabled: false, patterns: [], truncated: false },
    },
  };

  it("shows Unstaged | Staged switcher in Tracked & Untracked grouping and keeps separate hunk actions", async () => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({ ...bigDiff(2), path: "src/app.ts" });
    useUi.setState({
      changesView: ChangesView.Staging,
      stagingGroupBy: StagingGroupBy.TrackedUntracked,
      leftTab: "changes",
      changesAll: false,
    });
    useRepo.setState({
      summary: {
        path: "/r",
        workdir: "/r",
        headBranch: "main",
        headOid: "c1",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
      changes: twoSidedChanges,
      selectedFile: { path: "src/app.ts", source: "unstaged" },
      fileDiff: { ...bigDiff(2), path: "src/app.ts" },
      diffLoading: false,
      fileView: null,
    });

    const { rerender } = render(<ReviewWorkspace />);
    const group = screen.getByRole("group", { name: "Diff side" });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stage hunk" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Staged" }));
    await waitFor(() =>
      expect(useRepo.getState().selectedFile).toEqual({ path: "src/app.ts", source: "staged" }),
    );
    rerender(<ReviewWorkspace />);
    expect(screen.getByRole("button", { name: "Unstage hunk" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Staged" })).toHaveAttribute("aria-pressed", "true");
  });

  it("clears stale unstaged diff content when switching to Staged fails", async () => {
    invokeMock.mockReset();
    invokeMock.mockRejectedValue(new Error("staged diff unavailable"));
    useUi.setState({
      changesView: ChangesView.Staging,
      stagingGroupBy: StagingGroupBy.TrackedUntracked,
      leftTab: "changes",
      changesAll: false,
    });
    useRepo.setState({
      summary: {
        path: "/r",
        workdir: "/r",
        headBranch: "main",
        headOid: "c1",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
      changes: twoSidedChanges,
      selectedFile: { path: "src/app.ts", source: "unstaged" },
      fileDiff: { ...bigDiff(2), path: "src/app.ts" },
      diffLoading: false,
      fileView: null,
    });

    render(<ReviewWorkspace />);
    expect(screen.getByRole("button", { name: "Stage hunk" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Staged" }));
    await waitFor(() => expect(useRepo.getState().fileDiff).toBeNull());
    expect(screen.queryByRole("button", { name: "Stage hunk" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Unstage hunk" })).not.toBeInTheDocument();
    expect(screen.queryByText("line 0")).not.toBeInTheDocument();
  });

  it("hides switcher during inline editing, keeps dirty draft on cancel, and restores it after leaving", () => {
    useUi.setState({
      changesView: ChangesView.Staging,
      stagingGroupBy: StagingGroupBy.TrackedUntracked,
      confirm: null,
    });
    useRepo.setState({
      summary: {
        path: "/r",
        workdir: "/r",
        headBranch: "main",
        headOid: "c1",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
      changes: twoSidedChanges,
      selectedFile: { path: "src/app.ts", source: "unstaged" },
      fileDiff: { ...bigDiff(2), path: "src/app.ts" },
      fileView: {
        surface: "diff",
        path: "src/app.ts",
        loading: false,
        error: null,
        content: { text: "saved", size: 5, truncated: false, binary: false },
        edit: { draft: "dirty", baseSize: 5, baseExpectedState: "s", saving: false, error: null },
      },
      diffLoading: false,
    });

    const { rerender } = render(<ReviewWorkspace />);
    expect(screen.queryByRole("group", { name: "Diff side" })).not.toBeInTheDocument();

    // Closing inline edit requests confirmation; declining keeps the dirty draft and editor open.
    useRepo.getState().closeInlineDiffEdit();
    expect(useUi.getState().confirm).toBeTruthy();
    act(() => useUi.setState({ confirm: null }));
    expect(useRepo.getState().fileView?.edit?.draft).toBe("dirty");
    rerender(<ReviewWorkspace />);
    expect(screen.queryByRole("group", { name: "Diff side" })).not.toBeInTheDocument();

    // Once editing ends for the same two-sided file, the switcher returns.
    act(() => useRepo.setState({ fileView: null }));
    rerender(<ReviewWorkspace />);
    expect(screen.getByRole("group", { name: "Diff side" })).toBeInTheDocument();
  });

  it("treats corrupt changesView as Staging and hides switcher for single-side, commit, or Staged & Unstaged", () => {
    useUi.setState({
      changesView: "corrupt" as never,
      stagingGroupBy: StagingGroupBy.TrackedUntracked,
    });
    useRepo.setState({
      summary: {
        path: "/r",
        workdir: "/r",
        headBranch: "main",
        headOid: "c1",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
      changes: twoSidedChanges,
      selectedFile: { path: "src/app.ts", source: "unstaged" },
      fileDiff: { ...bigDiff(2), path: "src/app.ts" },
      fileView: null,
      diffLoading: false,
    });

    const { rerender } = render(<ReviewWorkspace />);
    expect(screen.getByRole("group", { name: "Diff side" })).toBeInTheDocument();

    // Commit diff hides switcher.
    act(() => useRepo.setState({ selectedFile: { path: "src/app.ts", source: "commit" } }));
    rerender(<ReviewWorkspace />);
    expect(screen.queryByRole("group", { name: "Diff side" })).not.toBeInTheDocument();

    // Single-side file hides switcher.
    act(() =>
      useRepo.setState({
        selectedFile: { path: "src/app.ts", source: "unstaged" },
        changes: { ...twoSidedChanges, staged: [] },
      }),
    );
    rerender(<ReviewWorkspace />);
    expect(screen.queryByRole("group", { name: "Diff side" })).not.toBeInTheDocument();

    // Default Staged & Unstaged grouping hides switcher even for two-sided files.
    act(() => {
      useUi.setState({
        changesView: ChangesView.Staging,
        stagingGroupBy: StagingGroupBy.StagedUnstaged,
      });
      useRepo.setState({ changes: twoSidedChanges });
    });
    rerender(<ReviewWorkspace />);
    expect(screen.queryByRole("group", { name: "Diff side" })).not.toBeInTheDocument();

    // Include view hides switcher.
    act(() => {
      useUi.setState({
        changesView: ChangesView.Include,
        stagingGroupBy: StagingGroupBy.TrackedUntracked,
      });
    });
    rerender(<ReviewWorkspace />);
    expect(screen.queryByRole("group", { name: "Diff side" })).not.toBeInTheDocument();
  });
});
