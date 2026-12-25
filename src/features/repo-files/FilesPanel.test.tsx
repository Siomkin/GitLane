import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RepoFiles } from "@/lib/api/git/types";
import { resolveText } from "@/lib/i18n";
import { useRepo } from "@/store/repo";
import { fileMenuOf, FileMenuKind, useUi } from "@/store/ui";
import { FilesPanel } from "./FilesPanel";

const { buildFileTreeMock, invokeMock } = vi.hoisted(() => ({
  buildFileTreeMock: vi.fn(),
  invokeMock: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("./tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./tree")>();
  return {
    ...actual,
    buildFileTree: (...args: Parameters<typeof actual.buildFileTree>) => {
      buildFileTreeMock(...args);
      return actual.buildFileTree(...args);
    },
  };
});

const summary = { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false };
const FILE_STATE = "repo-file:v1:test-state";

beforeEach(() => {
  buildFileTreeMock.mockClear();
  invokeMock.mockReset();
  // The change-gutter baseline read fires (fire-and-forget) after every file
  // open/reload; default it to "no baseline" so it never consumes the content
  // one-shot mocks the tests queue. It runs after the awaited content read, so
  // the content `mockResolvedValueOnce`s are always consumed first.
  invokeMock.mockImplementation((cmd: string) =>
    cmd === "repo_file_head_text" ? Promise.resolve(null) : Promise.resolve(undefined),
  );
  useRepo.setState({
    summary,
    repoFiles: null,
    commitTreeFiles: null,
    fileView: null,
    compare: null,
    fileHistory: null,
    operation: null,
    selectedFile: null,
    // Selection state: a repo switch wipes these in the real app; tests left
    // behind a commit selection would silently reuse the cached commit tree.
    selectedCommit: null,
    selectedCommits: [],
    wipSelected: false,
    selectionDiff: null,
  });
  useUi.setState({ confirm: null, menu: null, leftTab: "history", stackedReview: null, changesAll: false });
});

describe("FilesPanel", () => {
  it("loads the listing on first mount and renders the collapsed tree", async () => {
    invokeMock.mockImplementation((command: string) =>
      command === "list_repo_files"
        ? Promise.resolve({ paths: ["README.md", "src/App.tsx", "src/main.tsx"], truncated: false })
        : Promise.resolve(null),
    );
    render(<FilesPanel />);
    expect(await screen.findByText("README.md")).toBeInTheDocument();
    expect(invokeMock).toHaveBeenCalledWith("list_repo_files", { path: "/r" });
    // Directories start collapsed: the folder row shows, its children don't.
    expect(screen.getByText("src")).toBeInTheDocument();
    expect(screen.queryByText("App.tsx")).not.toBeInTheDocument();
  });

  it("expands a directory on click and opens a file in the center pane", async () => {
    invokeMock.mockImplementation((command: string) =>
      command === "list_repo_files"
        ? Promise.resolve({ paths: ["src/App.tsx"], truncated: false })
        : Promise.resolve({ text: "hi", size: 2, truncated: false, binary: false }),
    );
    render(<FilesPanel />);
    fireEvent.click(await screen.findByText("src"));
    fireEvent.click(await screen.findByText("App.tsx"));
    await waitFor(() => expect(useRepo.getState().fileView?.path).toBe("src/App.tsx"));
    expect(invokeMock).toHaveBeenCalledWith("repo_file_text", {
      path: "/r",
      file: "src/App.tsx",
      maxBytes: null,
    });
  });

  it("filters as a flat full-path list", async () => {
    invokeMock.mockResolvedValue({ paths: ["src/deep/Match.tsx", "other.ts"], truncated: false });
    render(<FilesPanel />);
    await screen.findByText("other.ts");
    fireEvent.change(screen.getByLabelText("Filter repository files"), {
      target: { value: "match" },
    });
    expect(screen.getByText("src/deep/Match.tsx")).toBeInTheDocument();
    expect(screen.queryByText("other.ts")).not.toBeInTheDocument();
  });

  it("rebuilds path structure only when the files array reference changes", () => {
    const files = ["README.md", "src/App.tsx"];
    useRepo.setState({ repoFiles: { files, truncated: false, loading: false, error: null } });
    render(<FilesPanel />);

    expect(buildFileTreeMock).toHaveBeenCalledTimes(1);
    expect(buildFileTreeMock).toHaveBeenLastCalledWith(files);

    fireEvent.click(screen.getByText("src"));
    fireEvent.change(screen.getByLabelText("Filter repository files"), {
      target: { value: "app" },
    });
    fireEvent.change(screen.getByLabelText("Filter repository files"), {
      target: { value: "" },
    });
    expect(buildFileTreeMock).toHaveBeenCalledTimes(1);

    const replacement = [...files];
    act(() => {
      useRepo.setState({
        repoFiles: { files: replacement, truncated: false, loading: false, error: null },
      });
    });
    expect(buildFileTreeMock).toHaveBeenCalledTimes(2);
    expect(buildFileTreeMock).toHaveBeenLastCalledWith(replacement);
  });

  it("ignores a superseded listing response resolved out of order", async () => {
    // Two loadRepoFiles calls; the first resolves LAST. The newer one must win.
    let resolveFirst: (v: RepoFiles) => void = () => {};
    invokeMock
      .mockImplementationOnce(() => new Promise<RepoFiles>((r) => (resolveFirst = r)))
      .mockImplementationOnce(() => Promise.resolve({ paths: ["new.ts"], truncated: false }));
    const p1 = useRepo.getState().loadRepoFiles();
    const p2 = useRepo.getState().loadRepoFiles();
    await p2;
    resolveFirst({ paths: ["stale.ts"], truncated: false });
    await p1;
    expect(useRepo.getState().repoFiles?.files).toEqual(["new.ts"]);
  });

  it("does not resurrect a file view whose open resolved after it was closed", async () => {
    let resolve: (v: unknown) => void = () => {};
    invokeMock.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const p = useRepo.getState().openRepoFile("src/App.tsx");
    useRepo.getState().closeRepoFile();
    resolve({ text: "late", size: 4, truncated: false, binary: false });
    await p;
    expect(useRepo.getState().fileView).toBeNull();
  });

  it("ignores a superseded open when a newer file open is in flight", async () => {
    let resolveA: (v: unknown) => void = () => {};
    invokeMock
      .mockImplementationOnce(() => new Promise((r) => (resolveA = r)))
      .mockImplementationOnce(() =>
        Promise.resolve({ text: "B", size: 1, truncated: false, binary: false }),
      );
    const pa = useRepo.getState().openRepoFile("a.ts");
    const pb = useRepo.getState().openRepoFile("b.ts");
    await pb;
    resolveA({ text: "A", size: 1, truncated: false, binary: false });
    await pa;
    // B was opened last; A's late response must not overwrite it.
    expect(useRepo.getState().fileView?.path).toBe("b.ts");
    expect(useRepo.getState().fileView?.content?.text).toBe("B");
  });

  it("does not republish a listing after the slice was reset (repo switch/close)", async () => {
    let resolve: (v: RepoFiles) => void = () => {};
    invokeMock.mockImplementationOnce(() => new Promise<RepoFiles>((r) => (resolve = r)));
    const p = useRepo.getState().loadRepoFiles();
    // Simulate a lifecycle reset nulling the slice while the request is in flight.
    useRepo.setState({ repoFiles: null });
    resolve({ paths: ["stale.ts"], truncated: false });
    await p;
    expect(useRepo.getState().repoFiles).toBeNull();
  });

  it("clears sibling inspection surfaces when opening a file (a real route)", async () => {
    invokeMock.mockResolvedValue({ text: "x", size: 1, truncated: false, binary: false });
    useRepo.setState({
      compare: { base: "a", head: "b" } as never,
      fileHistory: { path: "old.ts" } as never,
    });
    await useRepo.getState().openRepoFile("src/App.tsx");
    expect(useRepo.getState().compare).toBeNull();
    expect(useRepo.getState().fileHistory).toBeNull();
    expect(useRepo.getState().fileView?.path).toBe("src/App.tsx");
  });

  it("closes the viewer when the user navigates to a file or WIP", async () => {
    const open = { path: "a.ts", content: null, loading: false, error: null };
    // Selecting a working/commit file dismisses the standalone viewer.
    useRepo.setState({ fileView: { ...open }, changes: undefined as never });
    invokeMock.mockResolvedValue({ path: "b.ts", hunks: [], truncated: false, binary: false });
    await useRepo.getState().selectFile("b.ts", "unstaged");
    expect(useRepo.getState().fileView).toBeNull();
    // Selecting WIP dismisses it too.
    useRepo.setState({ fileView: { ...open } });
    useRepo.getState().selectWip();
    expect(useRepo.getState().fileView).toBeNull();
  });

  it("reloadFileView swaps content in place (watcher/checkout), keeping the viewer open", async () => {
    useRepo.setState({
      fileView: { path: "a.ts", content: { text: "old", size: 3, truncated: false, binary: false }, loading: false, error: null },
    });
    invokeMock.mockResolvedValueOnce({ text: "new", size: 3, truncated: false, binary: false });
    await useRepo.getState().reloadFileView();
    expect(useRepo.getState().fileView?.content?.text).toBe("new");
  });

  it("reloadFileView is a no-op under an open edit session (never clobbers the draft)", async () => {
    useRepo.setState({
      fileView: {
        path: "a.ts",
        content: { text: "old", size: 3, truncated: false, binary: false },
        loading: false,
        error: null,
        edit: {
          draft: "my edits",
          baseSize: 3,
          baseExpectedState: FILE_STATE,
          saving: false,
          error: null,
        },
      },
    });
    await useRepo.getState().reloadFileView();
    // The content is NOT re-read (so the draft is untouched); only the HEAD
    // baseline may refresh (for the change gutter after an external checkout).
    expect(invokeMock).not.toHaveBeenCalledWith("repo_file_text", expect.anything());
    expect(useRepo.getState().fileView?.edit?.draft).toBe("my edits");
  });

  it("reloadFileView closes the viewer when the file is gone (e.g. after checkout)", async () => {
    useRepo.setState({
      fileView: { path: "gone.ts", content: { text: "x", size: 1, truncated: false, binary: false }, loading: false, error: null },
    });
    invokeMock.mockRejectedValueOnce({
      kind: "internal",
      code: "fileMissing",
      message: "open gone.ts: No such file or directory",
    });
    await useRepo.getState().reloadFileView();
    expect(useRepo.getState().fileView).toBeNull();
  });

  it("reloadFileView keeps the last-good content on a transient read error", async () => {
    const good = { text: "still here", size: 10, truncated: false, binary: false };
    useRepo.setState({
      fileView: { path: "a.ts", content: good, loading: false, error: null },
    });
    invokeMock.mockRejectedValueOnce("temporary glitch");
    await useRepo.getState().reloadFileView();
    expect(useRepo.getState().fileView?.content?.text).toBe("still here");
  });

  it.each([
    ["fileMissing, any wording (Windows)", { kind: "internal", code: "fileMissing", message: "The system cannot find the file specified." }, true],
    ["fileMissing for a non-regular entry", { kind: "internal", code: "fileMissing", message: "open sub: refusing non-regular worktree file: \"sub\"" }, true],
    ["missing-sounding text without the code", { kind: "internal", message: "open a.ts: No such file or directory" }, false],
    ["permission denied (transient)", { kind: "internal", message: "open a.ts: Permission denied" }, false],
  ])("reloadFileView closes only on code fileMissing — %s", async (_label, rejection, closes) => {
    const good = { text: "keep", size: 4, truncated: false, binary: false };
    useRepo.setState({ fileView: { path: "a.ts", content: good, loading: false, error: null } });
    invokeMock.mockRejectedValueOnce(rejection);
    await useRepo.getState().reloadFileView();
    if (closes) expect(useRepo.getState().fileView).toBeNull();
    else expect(useRepo.getState().fileView?.content?.text).toBe("keep");
  });

  it("reloadFileView: an older reload can't overwrite a newer one", async () => {
    useRepo.setState({
      fileView: { path: "a.ts", content: { text: "v0", size: 2, truncated: false, binary: false }, loading: false, error: null },
    });
    let resolveOld: (v: unknown) => void = () => {};
    invokeMock
      .mockImplementationOnce(() => new Promise((r) => (resolveOld = r)))
      .mockResolvedValueOnce({ text: "v2", size: 2, truncated: false, binary: false });
    const older = useRepo.getState().reloadFileView();
    const newer = useRepo.getState().reloadFileView();
    await newer;
    resolveOld({ text: "v1", size: 2, truncated: false, binary: false });
    await older;
    expect(useRepo.getState().fileView?.content?.text).toBe("v2");
  });

  it("reloadFileView defers to a concurrent user-driven open", async () => {
    useRepo.setState({
      fileView: { path: "a.ts", content: { text: "old", size: 3, truncated: false, binary: false }, loading: false, error: null },
    });
    let resolveReload: (v: unknown) => void = () => {};
    invokeMock
      .mockImplementationOnce(() => new Promise((r) => (resolveReload = r))) // reload a.ts
      .mockResolvedValueOnce({ text: "B", size: 1, truncated: false, binary: false }); // open b.ts
    const reload = useRepo.getState().reloadFileView();
    await useRepo.getState().openRepoFile("b.ts");
    resolveReload({ text: "A-late", size: 6, truncated: false, binary: false });
    await reload;
    // The user opened b.ts; the late a.ts reload must not republish.
    expect(useRepo.getState().fileView?.path).toBe("b.ts");
    expect(useRepo.getState().fileView?.content?.text).toBe("B");
  });

  it("requestOpenRepoFile opens directly when the viewer is clean", async () => {
    invokeMock.mockResolvedValueOnce({ text: "B", size: 1, truncated: false, binary: false });
    useRepo.getState().requestOpenRepoFile("b.ts");
    await waitFor(() => expect(useRepo.getState().fileView?.path).toBe("b.ts"));
    expect(useUi.getState().confirm).toBeNull();
  });

  it("requestOpenRepoFile confirms (and defers the open) when the viewer is dirty", async () => {
    useRepo.setState({
      fileView: {
        path: "a.ts",
        content: { text: "old", size: 3, truncated: false, binary: false },
        loading: false,
        error: null,
        edit: {
          draft: "unsaved edits",
          baseSize: 3,
          baseExpectedState: FILE_STATE,
          saving: false,
          error: null,
        },
      },
    });
    useRepo.getState().requestOpenRepoFile("b.ts");
    // No open yet — a confirm is pending and the dirty file is still shown.
    expect(invokeMock).not.toHaveBeenCalled();
    expect(useRepo.getState().fileView?.path).toBe("a.ts");
    expect(resolveText(useUi.getState().confirm!.title)).toBe("Discard unsaved changes?");

    // Confirming discards and opens the new file.
    invokeMock.mockResolvedValueOnce({ text: "B", size: 1, truncated: false, binary: false });
    useUi.getState().confirm!.onConfirm();
    await waitFor(() => expect(useRepo.getState().fileView?.path).toBe("b.ts"));
  });

  it("saveFileEdit: a stale save can't publish into a reopened session", async () => {
    useRepo.setState({
      fileView: {
        path: "a.ts",
        content: { text: "v1", size: 2, truncated: false, binary: false, expectedState: FILE_STATE },
        loading: false,
        error: null,
        edit: { draft: "v2", baseSize: 2, baseExpectedState: FILE_STATE, saving: false, error: null },
      },
    });
    let resolveWrite!: (result: { size: number; expectedState: string }) => void;
    invokeMock.mockImplementationOnce(() => new Promise((r) => (resolveWrite = r))); // write_repo_file
    const save = useRepo.getState().saveFileEdit();
    // The user closes and reopens the same file, then starts a fresh edit while
    // the first write is still in flight (a new save session).
    useRepo.getState().closeRepoFile();
    useRepo.setState({
      fileView: {
        path: "a.ts",
        content: { text: "external", size: 8, truncated: false, binary: false, expectedState: "external-state" },
        loading: false,
        error: null,
      },
    });
    useRepo.getState().beginFileEdit();
    useRepo.getState().updateFileDraft("external edits");
    resolveWrite({ size: 2, expectedState: "saved-state" });
    await save;
    // The old save's result must not clobber the new session.
    expect(useRepo.getState().fileView?.content?.text).toBe("external");
    expect(useRepo.getState().fileView?.edit?.draft).toBe("external edits");
  });

  it("saveFileEdit: a repo-A success can't publish into repo B at the same path", async () => {
    useRepo.setState({
      summary,
      fileView: {
        path: "same.ts",
        content: { text: "A-old", size: 5, truncated: false, binary: false, expectedState: "state-a" },
        loading: false,
        error: null,
        edit: { draft: "A-new", baseSize: 5, baseExpectedState: "state-a", saving: false, error: null },
      },
    });
    let resolveWrite!: (result: { size: number; expectedState: string }) => void;
    invokeMock.mockImplementationOnce(() => new Promise((resolve) => (resolveWrite = resolve)));
    const save = useRepo.getState().saveFileEdit();

    useRepo.setState({
      summary: { ...summary, path: "/b", workdir: "/b" },
      fileView: {
        path: "same.ts",
        content: { text: "B-old", size: 5, truncated: false, binary: false, expectedState: "state-b" },
        loading: false,
        error: null,
        edit: { draft: "B-draft", baseSize: 5, baseExpectedState: "state-b", saving: false, error: null },
      },
    });
    resolveWrite({ size: 5, expectedState: "state-a-next" });
    await save;

    expect(useRepo.getState().fileView?.content?.text).toBe("B-old");
    expect(useRepo.getState().fileView?.content?.expectedState).toBe("state-b");
    expect(useRepo.getState().fileView?.edit).toEqual({
      draft: "B-draft",
      baseSize: 5,
      baseExpectedState: "state-b",
      saving: false,
      error: null,
    });
  });

  it("saveFileEdit: a repo-A rejection can't publish an error into repo B", async () => {
    useRepo.setState({
      summary,
      fileView: {
        path: "same.ts",
        content: { text: "A-old", size: 5, truncated: false, binary: false, expectedState: "state-a" },
        loading: false,
        error: null,
        edit: { draft: "A-new", baseSize: 5, baseExpectedState: "state-a", saving: false, error: null },
      },
    });
    let rejectWrite!: (error: Error) => void;
    invokeMock.mockImplementationOnce(() => new Promise((_resolve, reject) => (rejectWrite = reject)));
    const save = useRepo.getState().saveFileEdit();

    useRepo.setState({
      summary: { ...summary, path: "/b", workdir: "/b" },
      fileView: {
        path: "same.ts",
        content: { text: "B-old", size: 5, truncated: false, binary: false, expectedState: "state-b" },
        loading: false,
        error: null,
        edit: { draft: "B-draft", baseSize: 5, baseExpectedState: "state-b", saving: false, error: null },
      },
    });
    rejectWrite(new Error("stale A lease"));
    await save;

    expect(useRepo.getState().fileView?.edit?.draft).toBe("B-draft");
    expect(useRepo.getState().fileView?.edit?.baseExpectedState).toBe("state-b");
    expect(useRepo.getState().fileView?.edit?.error).toBeNull();
  });

  it("requestOpenRepoFile is a no-op while a save is in flight", () => {
    useRepo.setState({
      fileView: {
        path: "a.ts",
        content: { text: "x", size: 1, truncated: false, binary: false },
        loading: false,
        error: null,
        edit: { draft: "edited", baseSize: 1, baseExpectedState: FILE_STATE, saving: true, error: null },
      },
    });
    useRepo.getState().requestOpenRepoFile("b.ts");
    // No discard confirm and no navigation — the in-flight write can't be undone.
    expect(useUi.getState().confirm).toBeNull();
    expect(useRepo.getState().fileView?.path).toBe("a.ts");
  });

  it("discard confirm rechecks saving — a ⌘S after the dialog opens blocks navigation", () => {
    useRepo.setState({
      fileView: {
        path: "a.ts",
        content: { text: "x", size: 1, truncated: false, binary: false },
        loading: false,
        error: null,
        edit: { draft: "edited", baseSize: 1, baseExpectedState: FILE_STATE, saving: false, error: null },
      },
    });
    // Dirty but not saving → a discard confirm is offered.
    useRepo.getState().requestOpenRepoFile("b.ts");
    const confirm = useUi.getState().confirm;
    expect(resolveText(confirm!.title)).toBe("Discard unsaved changes?");
    // A save starts before the user confirms.
    useRepo.setState((s) => ({
      fileView: { ...s.fileView!, edit: { ...s.fileView!.edit!, saving: true } },
    }));
    confirm!.onConfirm();
    // Navigation is blocked (the write can't be undone); still on a.ts.
    expect(useRepo.getState().fileView?.path).toBe("a.ts");
    expect(invokeMock).not.toHaveBeenCalledWith("repo_file_text", expect.anything());
  });

  it("baseline fetch: a stale HEAD read can't overwrite a newer one", async () => {
    let headCalls = 0;
    let resolveStale!: (v: string) => void;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd !== "repo_file_head_text") return Promise.resolve(undefined);
      headCalls++;
      return headCalls === 1 ? new Promise((r) => (resolveStale = r)) : Promise.resolve("NEW");
    });
    useRepo.setState({
      fileView: {
        path: "a.ts",
        content: { text: "x", size: 1, truncated: false, binary: false },
        loading: false,
        error: null,
        edit: { draft: "x", baseSize: 1, baseExpectedState: FILE_STATE, saving: false, error: null },
      },
    });
    // Two baseline fetches (reloadFileView refreshes the baseline while editing).
    await useRepo.getState().reloadFileView(); // baseline #1 — pending
    await useRepo.getState().reloadFileView(); // baseline #2 — resolves "NEW"
    await waitFor(() => expect(useRepo.getState().fileView?.baseline).toBe("NEW"));
    // The older read now lands, but its generation is stale → dropped.
    resolveStale("OLD");
    await Promise.resolve();
    await Promise.resolve();
    expect(useRepo.getState().fileView?.baseline).toBe("NEW");
  });

  it("surfaces a listing failure with a retry", async () => {
    invokeMock.mockRejectedValueOnce("boom");
    invokeMock.mockResolvedValueOnce({ paths: ["ok.ts"], truncated: false });
    render(<FilesPanel />);
    expect(await screen.findByText("Couldn't list files.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("ok.ts")).toBeInTheDocument();
  });

  it("badges a truncated listing as partial, and doesn't when it's complete", async () => {
    // The backend caps the listing; the tree must never look complete when it
    // is a prefix — the badge (and its tooltip) is that admission.
    invokeMock.mockImplementation((command: string) =>
      command === "list_repo_files"
        ? Promise.resolve({ paths: ["a.ts", "b.ts"], truncated: true })
        : Promise.resolve(null),
    );
    const { unmount } = render(<FilesPanel />);
    expect(await screen.findByText("Partial")).toBeInTheDocument();
    expect(screen.getByText("Partial")).toHaveAttribute(
      "title",
      expect.stringContaining("history search"),
    );
    unmount();

    useRepo.setState({ repoFiles: null });
    invokeMock.mockImplementation((command: string) =>
      command === "list_repo_files"
        ? Promise.resolve({ paths: ["a.ts", "b.ts"], truncated: false })
        : Promise.resolve(null),
    );
    render(<FilesPanel />);
    expect(await screen.findByText("a.ts")).toBeInTheDocument();
    expect(screen.queryByText("Partial")).not.toBeInTheDocument();
  });

  it("opens FileMenuKind.RepoFile on right-clicking a FileRow in tree and filtered modes", async () => {
    useRepo.setState({
      repoFiles: { files: ["README.md", "src/App.tsx"], truncated: false, loading: false, error: null },
    });
    render(<FilesPanel />);

    // Tree mode: expand folder then right-click file row
    fireEvent.click(screen.getByText("src"));
    const treeRow = screen.getByText("App.tsx").closest("button")!;
    const treeEvent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 240 });
    fireEvent(treeRow, treeEvent);
    expect(treeEvent.defaultPrevented).toBe(true);
    expect(fileMenuOf(useUi.getState())).toEqual({
      kind: FileMenuKind.RepoFile,
      x: 120,
      y: 240,
      path: "src/App.tsx",
    });

    // Filtered mode: right-click matching file row
    useUi.setState({ menu: null });
    fireEvent.change(screen.getByLabelText("Filter repository files"), {
      target: { value: "App" },
    });
    const filteredRow = screen.getByText("src/App.tsx").closest("button")!;
    const filteredEvent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 55, clientY: 85 });
    fireEvent(filteredRow, filteredEvent);
    expect(filteredEvent.defaultPrevented).toBe(true);
    expect(fileMenuOf(useUi.getState())).toEqual({
      kind: FileMenuKind.RepoFile,
      x: 55,
      y: 85,
      path: "src/App.tsx",
    });
  });
});

// Issue #714: the Files tab follows the selection. A single selected commit
// shows that commit's full tree and opens rows from the commit's blobs; every
// other route (WIP, multi-select, nothing) keeps the worktree listing.
describe("FilesPanel — selection linkage", () => {
  const OID_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const OID_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

  const selectCommits = (...oids: string[]) =>
    useRepo.setState({
      selectedCommit: oids[0] ?? null,
      selectedCommits: oids,
      wipSelected: false,
      selectionDiff: null,
    });

  const mockListings = (commitPaths: string[], worktreePaths: string[]) => {
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_commit_files") {
        return Promise.resolve({ paths: commitPaths, truncated: false });
      }
      if (command === "list_repo_files") {
        return Promise.resolve({ paths: worktreePaths, truncated: false });
      }
      return Promise.resolve({ text: "hi", size: 2, truncated: false, binary: false });
    });
  };

  it("a selected commit lists that commit's full tree, not the worktree", async () => {
    selectCommits(OID_A);
    mockListings(["README.md", "src/App.tsx"], ["worktree-only.ts"]);
    render(<FilesPanel />);

    expect(await screen.findByText("README.md")).toBeInTheDocument();
    expect(invokeMock).toHaveBeenCalledWith("list_commit_files", { path: "/r", oid: OID_A });
    expect(invokeMock).not.toHaveBeenCalledWith("list_repo_files", expect.anything());
    expect(screen.queryByText("worktree-only.ts")).not.toBeInTheDocument();
    // The context mark names the commit (short hash), not the workspace.
    expect(screen.getByTitle("Showing the repository as it was at commit aaaaaaa.")).toBeInTheDocument();
  });

  it("a commit-view row opens the blob from that commit (read-only, no worktree read)", async () => {
    selectCommits(OID_A);
    mockListings(["src/App.tsx"], []);
    render(<FilesPanel />);
    fireEvent.click(await screen.findByText("src"));
    fireEvent.click(await screen.findByText("App.tsx"));

    await waitFor(() => expect(useRepo.getState().fileView?.path).toBe("src/App.tsx"));
    expect(useRepo.getState().fileView?.oid).toBe(OID_A);
    expect(invokeMock).toHaveBeenCalledWith("commit_file_text", {
      path: "/r",
      oid: OID_A,
      file: "src/App.tsx",
    });
    expect(invokeMock).not.toHaveBeenCalledWith("repo_file_text", expect.anything());
    // No HEAD-diff baseline for an immutable view.
    expect(invokeMock).not.toHaveBeenCalledWith("repo_file_head_text", expect.anything());
  });

  it("switching commits drops the previous tree immediately and never lets a stale listing republish", async () => {
    selectCommits(OID_A);
    mockListings(["a-file.ts"], []);
    render(<FilesPanel />);
    expect(await screen.findByText("a-file.ts")).toBeInTheDocument();

    // Select commit B: A's rows must vanish the same frame, not linger while
    // B loads.
    let resolveB!: (v: unknown) => void;
    invokeMock.mockImplementationOnce(
      (_cmd: string) => new Promise((r) => (resolveB = r)),
    );
    act(() => selectCommits(OID_B));
    expect(screen.queryByText("a-file.ts")).not.toBeInTheDocument();

    // B resolves after A's selection is history — the slice's oid keeps it.
    resolveB({ paths: ["b-file.ts"], truncated: false });
    await waitFor(() => expect(screen.getByText("b-file.ts")).toBeInTheDocument());
    expect(useRepo.getState().commitTreeFiles?.oid).toBe(OID_B);
  });

  it("out-of-order commit listings: the older selection's response cannot republish", async () => {
    let resolveA!: (v: unknown) => void;
    let commitCalls = 0;
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_commit_files") {
        commitCalls++;
        // First call (A) is held; the second (B) resolves immediately.
        return commitCalls === 1
          ? new Promise((r) => (resolveA = r))
          : Promise.resolve({ paths: ["new.ts"], truncated: false });
      }
      return Promise.resolve({ paths: [], truncated: false });
    });
    const p1 = useRepo.getState().loadCommitTreeFiles(OID_A);
    const p2 = useRepo.getState().loadCommitTreeFiles(OID_B);
    await p2;
    resolveA({ paths: ["stale.ts"], truncated: false });
    await p1;
    expect(useRepo.getState().commitTreeFiles?.oid).toBe(OID_B);
    expect(useRepo.getState().commitTreeFiles?.files).toEqual(["new.ts"]);
  });

  it("WIP / multi-select / no selection keep the worktree listing with the workspace mark", async () => {
    mockListings(["commit-only.ts"], ["worktree.ts"]);

    // WIP row selected.
    useRepo.setState({ selectedCommit: OID_A, selectedCommits: [OID_A], wipSelected: true });
    const { unmount } = render(<FilesPanel />);
    expect(await screen.findByText("worktree.ts")).toBeInTheDocument();
    expect(screen.queryByText("commit-only.ts")).not.toBeInTheDocument();
    expect(screen.getByTitle("Files on disk right now — tracked and untracked.")).toBeInTheDocument();
    expect(invokeMock).not.toHaveBeenCalledWith("list_commit_files", expect.anything());
    unmount();

    // Multi-select (merged diff): a union of changes, not one tree.
    useRepo.setState({
      commitTreeFiles: null,
      selectedCommit: OID_A,
      selectedCommits: [OID_A, OID_B],
      wipSelected: false,
    });
    render(<FilesPanel />);
    expect(await screen.findByText("worktree.ts")).toBeInTheDocument();
    expect(screen.queryByText("commit-only.ts")).not.toBeInTheDocument();
  });

  it("commit rows carry no context menu — its affordances act on the worktree leaf", async () => {
    selectCommits(OID_A);
    mockListings(["src/App.tsx"], []);
    render(<FilesPanel />);
    fireEvent.click(await screen.findByText("src"));
    const row = screen.getByText("App.tsx").closest("button")!;
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    fireEvent(row, event);
    expect(event.defaultPrevented).toBe(false);
    expect(useUi.getState().menu).toBeNull();
  });

  it("a failed commit listing surfaces its own retry against the same oid", async () => {
    selectCommits(OID_A);
    let failing = true;
    invokeMock.mockImplementation((command: string) => {
      if (command === "list_commit_files") {
        return failing ? Promise.reject("boom") : Promise.resolve({ paths: ["ok.ts"], truncated: false });
      }
      return Promise.resolve({ paths: [], truncated: false });
    });
    render(<FilesPanel />);
    expect(await screen.findByText("Couldn't list files.")).toBeInTheDocument();
    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("ok.ts")).toBeInTheDocument();
    // Call 1 is the failed commit load, 2 the retry — no eager worktree listing.
    expect(invokeMock).toHaveBeenCalledTimes(2);
    expect(invokeMock).toHaveBeenNthCalledWith(2, "list_commit_files", { path: "/r", oid: OID_A });
  });

  it("keeps the worktree listing when the left sidebar is on Changes, even with a commit selected", async () => {
    selectCommits(OID_A);
    useUi.setState({ leftTab: "changes" });
    mockListings(["commit-only.ts"], ["worktree.ts"]);
    render(<FilesPanel />);
    expect(await screen.findByText("worktree.ts")).toBeInTheDocument();
    expect(screen.queryByText("commit-only.ts")).not.toBeInTheDocument();
    expect(screen.getByTitle("Files on disk right now — tracked and untracked.")).toBeInTheDocument();
    expect(invokeMock).not.toHaveBeenCalledWith("list_commit_files", expect.anything());
  });

  it("a commit view never reloads from the worktree and never enters an edit session", async () => {
    useRepo.setState({
      fileView: {
        path: "a.ts",
        oid: OID_A,
        content: { text: "x", size: 1, truncated: false, binary: false, expectedState: FILE_STATE },
        loading: false,
        error: null,
      },
    });
    await useRepo.getState().reloadFileView();
    expect(invokeMock).not.toHaveBeenCalled();
    useRepo.getState().beginFileEdit();
    expect(useRepo.getState().fileView?.edit).toBeFalsy();
    expect(useRepo.getState().fileView?.content?.expectedState).toBe(FILE_STATE);
  });

  it("a delayed worktree HEAD baseline does not attach to a historical commit view of the same path", async () => {
    let resolveBaseline!: (v: string | null) => void;
    invokeMock.mockImplementation((command: string) => {
      if (command === "repo_file_text") {
        return Promise.resolve({ text: "worktree", size: 8, truncated: false, binary: false });
      }
      if (command === "repo_file_head_text") {
        return new Promise<string | null>((r) => (resolveBaseline = r));
      }
      if (command === "commit_file_text") {
        return Promise.resolve({ text: "history", size: 7, truncated: false, binary: false });
      }
      return Promise.resolve(null);
    });

    await useRepo.getState().openRepoFile("a.ts");
    await useRepo.getState().openRepoFile("a.ts", undefined, OID_A);
    resolveBaseline("head baseline");
    await new Promise((r) => setTimeout(r, 0));

    expect(useRepo.getState().fileView?.oid).toBe(OID_A);
    expect(useRepo.getState().fileView?.baseline).toBeUndefined();
  });

  it("toggles an open worktree file viewer closed on re-click without re-reading", async () => {
    invokeMock.mockImplementation((command: string) =>
      command === "list_repo_files"
        ? Promise.resolve({ paths: ["src/App.tsx"], truncated: false })
        : command === "repo_file_text"
          ? Promise.resolve({ text: "hi", size: 2, truncated: false, binary: false })
          : Promise.resolve(null),
    );
    render(<FilesPanel />);
    fireEvent.click(await screen.findByText("src"));
    const row = await screen.findByRole("button", { name: "App.tsx" });
    expect(row).not.toHaveAttribute("aria-current");

    fireEvent.click(row);
    await waitFor(() => expect(useRepo.getState().fileView?.path).toBe("src/App.tsx"));
    expect(row).toHaveAttribute("aria-current", "true");

    invokeMock.mockClear();
    fireEvent.click(row);
    expect(useRepo.getState().fileView).toBeNull();
    expect(row).not.toHaveAttribute("aria-current");
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("toggles an open commit file viewer closed, and switches when the same path belongs to another commit", async () => {
    selectCommits(OID_A);
    mockListings(["src/App.tsx"], []);
    render(<FilesPanel />);
    fireEvent.click(await screen.findByText("src"));
    const rowA = await screen.findByRole("button", { name: "App.tsx" });

    fireEvent.click(rowA);
    await waitFor(() => expect(useRepo.getState().fileView?.oid).toBe(OID_A));
    expect(rowA).toHaveAttribute("aria-current", "true");

    // Re-click at OID_A toggles closed without re-reading.
    invokeMock.mockClear();
    fireEvent.click(rowA);
    expect(useRepo.getState().fileView).toBeNull();
    expect(rowA).not.toHaveAttribute("aria-current");
    expect(invokeMock).not.toHaveBeenCalled();

    // Re-open at OID_A, then select commit B: row in commit B is not highlighted and opens commit B.
    fireEvent.click(rowA);
    await waitFor(() => expect(useRepo.getState().fileView?.oid).toBe(OID_A));
    act(() => selectCommits(OID_B));
    const rowB = await screen.findByRole("button", { name: "App.tsx" });
    expect(rowB).not.toHaveAttribute("aria-current");

    fireEvent.click(rowB);
    await waitFor(() => expect(useRepo.getState().fileView?.oid).toBe(OID_B));
    expect(rowB).toHaveAttribute("aria-current", "true");
  });

  it("confirms before toggle-closing a dirty file editor", () => {
    useRepo.setState({
      repoFiles: { files: ["README.md"], truncated: false, loading: false, error: null },
      fileView: {
        path: "README.md",
        oid: null,
        content: { text: "old", size: 3, truncated: false, binary: false },
        loading: false,
        error: null,
        edit: { draft: "unsaved", baseSize: 3, baseExpectedState: FILE_STATE, saving: false, error: null },
      },
    });
    render(<FilesPanel />);
    const row = screen.getByRole("button", { name: "README.md" });
    expect(row).toHaveAttribute("aria-current", "true");

    fireEvent.click(row);
    expect(resolveText(useUi.getState().confirm!.title)).toBe("Discard unsaved changes?");
    expect(useRepo.getState().fileView?.path).toBe("README.md");

    // Declining preserves the draft.
    act(() => useUi.setState({ confirm: null }));
    expect(useRepo.getState().fileView?.edit?.draft).toBe("unsaved");

    // Confirming closes the viewer.
    fireEvent.click(row);
    act(() => useUi.getState().confirm!.onConfirm());
    expect(useRepo.getState().fileView).toBeNull();
  });

  it("does not mark a row active while inline diff edit owns the fileView", async () => {
    useUi.setState({ leftTab: "changes", changesAll: false });
    useRepo.setState({
      repoFiles: { files: ["README.md"], truncated: false, loading: false, error: null },
      selectedFile: { path: "README.md", source: "unstaged" },
      fileView: {
        surface: "diff",
        path: "README.md",
        content: { text: "old", size: 3, truncated: false, binary: false },
        loading: false,
        error: null,
        edit: { draft: "dirty", baseSize: 3, baseExpectedState: FILE_STATE, saving: false, error: null },
      },
    });
    render(<FilesPanel />);
    const row = screen.getByRole("button", { name: "README.md" });
    expect(row).not.toHaveAttribute("aria-current");

    invokeMock.mockResolvedValueOnce({ text: "disk", size: 4, truncated: false, binary: false });
    fireEvent.click(row);
    expect(useUi.getState().confirm).toBeTruthy();
    act(() => useUi.getState().confirm!.onConfirm());
    await waitFor(() => expect(useRepo.getState().fileView?.surface).toBeUndefined());
    expect(useRepo.getState().fileView?.path).toBe("README.md");
  });
});
