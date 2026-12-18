import { afterEach, describe, it, expect, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { DiscardAllPreview, FileChange } from "@/lib/api";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { useRepo } from "@/store/repo";
import { useUi, fileMenuOf, FileMenuKind, MenuKind } from "@/store/ui";
import { applyLocale, resetToDefaultLocale, resolveText } from "@/lib/i18n";
import { FileListView } from "@/lib/ui";
import { useAcpAgents } from "@/store/acpAgents";
import { useTerminalAgents } from "@/store/terminalAgents";
import { FileContextMenu } from "@/components/chrome/overlays";
import { WorkingInspector } from "./WorkingInspector";

const staged = (path: string): FileChange => ({ path, status: "M", add: 1, del: 0, binary: false });

beforeEach(() => {
  // Reset the git-domain slice this component reads to a clean, empty tree.
  useRepo.setState({
    changes: { staged: [], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
    selectedFile: null,
    fileView: null,
    compare: null,
    fileHistory: null,
    operation: null,
  });
  // The changed-files view is now shared ui state (persists across the app), so
  // reset it per test — otherwise a prior test's Tree toggle leaks in.
  useUi.setState({ menu: null, confirm: null, leftTab: "history", stackedReview: null, changesAll: false, fileListView: FileListView.Path });
  // These cases cover the two-section list, which is the Staging-area view;
  // the Include view has its own suite (IncludeFileSection.test.tsx).
  useUi.setState({ changesView: "staging" });
  // The embedded commit composer reads the terminal-agents store on render.
  // Stub it so the mocked `invoke` can't leave `agents` unset (its loader would
  // otherwise resolve to a non-array and crash `selectEnabledAgents`).
  useTerminalAgents.setState({ agents: [], loading: false, error: null, loadAgents: vi.fn(async () => {}) });
  useAcpAgents.setState({ agents: [], loading: false, error: null, loadAgents: vi.fn(async () => {}) });
});

describe("WorkingInspector", () => {
  it("shows the empty state when there are no changes", () => {
    render(<WorkingInspector onOpenChanges={() => {}} />);
    expect(screen.getByRole("heading", { name: /0 changes on/i })).toBeInTheDocument();
    // Both the Unstaged and Staged sections render their "No files." placeholder.
    expect(screen.getAllByText("No files.")).toHaveLength(2);
  });

  it("counts a partly staged file once in the header", () => {
    useRepo.setState({
      changes: {
        staged: [staged("a.ts")],
        unstaged: [staged("a.ts")],
        conflicted: [],
        advanced: emptyAdvancedState,
      },
      selectedFile: { path: "a.ts", source: "staged" },
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);
    expect(screen.getByRole("heading", { name: /^1 change on/i })).toBeInTheDocument();
  });

  it("replaces Start commit with an inline composer disabled for an empty stage", () => {
    render(<WorkingInspector onOpenChanges={() => {}} />);
    expect(screen.queryByRole("button", { name: "Start commit" })).not.toBeInTheDocument();
    // The composer mounts as its collapsed bar; expanding reveals the editor.
    fireEvent.click(screen.getByRole("button", { name: "Expand commit composer" }));
    expect(screen.getByRole("textbox", { name: "Commit summary" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Commit 0 files/ })).toBeDisabled();
  });

  it("keeps the inline composer in the main inspector once something is staged", () => {
    // selectedFile already points at the staged file, so the keep-selection
    // effect is a no-op (no async selectFile → no IPC needed here).
    useRepo.setState({
      changes: { staged: [staged("a.ts")], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: { path: "a.ts", source: "staged" },
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);
    expect(screen.queryByRole("button", { name: "Start commit" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand commit composer" })).toBeInTheDocument();
  });

  it("filters both sections and hides Stage all while the filter narrows a section", async () => {
    const user = userEvent.setup();
    useRepo.setState({
      changes: {
        staged: [staged("src/api/git.ts")],
        // "gitignore" matches by name; "repo.ts" sits under a "git"-ish path
        // but its name doesn't match, so it must drop out.
        unstaged: [staged("src/store/repo.ts"), staged("docs/.gitignore")],
        conflicted: [],
        advanced: emptyAdvancedState,
      },
      selectedFile: { path: "src/api/git.ts", source: "staged" },
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Filter files" }));
    await user.type(screen.getByPlaceholderText(/Filter files/), "git");

    // The narrowed section shows "matching / total"; a section where every
    // file matches keeps its plain count. The non-match drops out.
    expect(screen.getByText("Unstaged (1 / 2)")).toBeInTheDocument();
    expect(screen.getByText("Staged (1)")).toBeInTheDocument();
    expect(screen.queryByText("repo.ts")).not.toBeInTheDocument();
    // Stage all acts on every file, so it hides while the section is narrowed;
    // the unfiltered Staged section keeps its Unstage all.
    expect(screen.queryByRole("button", { name: "Stage all" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unstage all" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.getByText("Unstaged (2)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stage all" })).toBeInTheDocument();
  });

  it("offers the filter in a conflict-only worktree and never erases the conflicts section", async () => {
    const user = userEvent.setup();
    // Conflicts are excluded from the staged/unstaged totals, so this is the
    // case where a `total > 0` gate would hide the filter entirely.
    useRepo.setState({
      changes: {
        staged: [],
        unstaged: [],
        conflicted: [staged("src/merge.ts")],
        advanced: emptyAdvancedState,
      },
      selectedFile: null,
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Filter files" }));
    await user.type(screen.getByPlaceholderText(/Filter files/), "nomatch");

    // The section stays put with its count — unresolved paths are git state the
    // user must act on, so a non-matching filter must not make them disappear.
    expect(screen.getByText("Conflicts (0 / 1)")).toBeInTheDocument();
    expect(screen.getByText(/Unresolved paths git still considers conflicted/)).toBeInTheDocument();
    expect(screen.queryByText("merge.ts")).not.toBeInTheDocument();
  });

  it("disables staging for a visible path outside sparse checkout", () => {
    useRepo.setState({
      changes: {
        staged: [],
        unstaged: [staged("docs/hidden.txt")],
        conflicted: [],
        advanced: {
          submodules: [],
          lfs: { detected: false, installed: null, issues: [] },
          sparseCheckout: { enabled: true, patterns: ["/*", "!/*/", "/src/"], truncated: false },
        },
      },
      selectedFile: { path: "docs/hidden.txt", source: "unstaged" },
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);

    const stage = screen.getByRole("button", { name: "Stage file" });
    expect(stage).toBeDisabled();
    expect(stage).toHaveAttribute(
      "title",
      "Outside sparse checkout. Expand the sparse checkout or use git add --sparse.",
    );
  });

  it("right-clicking an unstaged row opens the file context menu for that path", () => {
    useRepo.setState({
      changes: { staged: [], unstaged: [staged("src/a.ts")], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: { path: "src/a.ts", source: "unstaged" },
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);
    fireEvent.contextMenu(screen.getByText("a.ts"));
    const menu = fileMenuOf(useUi.getState());
    expect(menu?.path).toBe("src/a.ts");
    expect(menu).toMatchObject({ kind: FileMenuKind.Working, discard: { staged: false } });
  });

  it("right-clicking a staged row marks the menu as staged", () => {
    useRepo.setState({
      changes: { staged: [staged("src/b.ts")], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: { path: "src/b.ts", source: "staged" },
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);
    fireEvent.contextMenu(screen.getByText("b.ts"));
    expect(fileMenuOf(useUi.getState())).toMatchObject({
      kind: FileMenuKind.Working,
      discard: { staged: true },
    });
  });

  it("still opens a working-tree menu for renames (Discard suppressed in the menu)", () => {
    // Discard can't safely undo a rename's old side; FileContextMenu hides Discard
    // when status is R, but the row still gets Ignore / Open / Reveal / History.
    useRepo.setState({
      changes: { staged: [{ path: "src/new.ts", status: "R", add: 0, del: 0, binary: false }], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: { path: "src/new.ts", source: "staged" },
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);
    fireEvent.contextMenu(screen.getByText("new.ts"));
    const menu = fileMenuOf(useUi.getState());
    expect(menu?.path).toBe("src/new.ts");
    expect(menu).toMatchObject({ kind: FileMenuKind.Working, discard: { staged: true } });
  });

  it("groups working files into a tree and stages a whole folder from the roll-up", async () => {
    const stagePaths = vi.fn();
    useRepo.setState({
      changes: { staged: [], unstaged: [staged("src/a.ts"), staged("src/b.ts")], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: { path: "src/a.ts", source: "unstaged" },
      stagePaths,
    });
    const user = userEvent.setup();
    render(<WorkingInspector onOpenChanges={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Tree" }));

    // Both files now sit under one directory header.
    const header = screen.getByText("src").closest(".group") as HTMLElement;
    expect(header).toBeTruthy();

    // The folder roll-up stages every file under it in one action.
    await user.click(within(header).getByRole("button", { name: "Stage" }));
    expect(stagePaths).toHaveBeenCalledWith(["src/a.ts", "src/b.ts"]);
  });

  it("shows the Path/Tree toggle for a conflict-only tree and groups conflicts under a folder", async () => {
    // Mid-merge the staged/unstaged lists can be empty while conflicts remain;
    // the toggle must still appear (it drives the read-only conflicts list) and
    // Tree view must group them — GL-28 review follow-up.
    const conflict = (path: string): FileChange => ({ path, status: "X", add: 0, del: 0, binary: false });
    useRepo.setState({
      changes: { staged: [], unstaged: [], conflicted: [conflict("src/a.ts"), conflict("src/b.ts")], advanced: emptyAdvancedState },
      selectedFile: null,
    });
    const user = userEvent.setup();
    render(<WorkingInspector onOpenChanges={() => {}} />);

    const pathBtn = screen.getByRole("button", { name: "Path" });
    const treeBtn = screen.getByRole("button", { name: "Tree" });
    expect(pathBtn).toHaveAttribute("aria-pressed", "true");
    expect(treeBtn).toHaveAttribute("aria-pressed", "false");

    // Switching to Tree regroups the conflicts under one directory header (in
    // Path view "src" only appears as per-row dirnames).
    await user.click(treeBtn);
    expect(treeBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("src")).toBeInTheDocument();
  });

  it("rings the row whose context menu is open", () => {
    useRepo.setState({
      changes: { staged: [], unstaged: [staged("src/a.ts")], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: { path: "src/a.ts", source: "unstaged" },
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);
    const row = screen.getByText("a.ts").closest("button")!;
    // `ring-1` is unique to the menu-target highlight (focusRing uses ring-2).
    expect(row.className).not.toMatch(/ring-1\b/);
    fireEvent.contextMenu(screen.getByText("a.ts"));
    expect(screen.getByText("a.ts").closest("button")!.className).toMatch(/ring-1\b/);
  });

  it("renders natural branch-first Chinese word order for the changes header", async () => {
    useRepo.setState({
      summary: {
        path: "/repo",
        workdir: "/repo",
        headBranch: "main",
        headOid: "abc1234",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
      changes: {
        staged: [staged("src/a.ts")],
        unstaged: [staged("src/b.ts")],
        conflicted: [],
        advanced: emptyAdvancedState,
      },
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("2 changes on main");

    await act(async () => {
      await applyLocale("zh-CN");
    });

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("main 上的 2 处更改");
    });
  });

  it("does not pre-highlight a working file on the graph, opens on click, and toggles closed on re-click", async () => {
    const user = userEvent.setup();
    invokeMock.mockResolvedValue({ path: "src/a.ts", status: "M", hunks: [], binary: false, truncated: false, add: 1, del: 0 });
    useRepo.setState({
      changes: { staged: [], unstaged: [staged("src/a.ts")], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: { path: "src/a.ts", source: "unstaged" },
    });
    render(
      <WorkingInspector
        onOpenChanges={(all) => useUi.setState({ leftTab: "changes", changesAll: !!all })}
      />,
    );

    const row = screen.getByRole("button", { name: /a\.ts/ });
    expect(row).not.toHaveAttribute("aria-current");

    await user.click(row);
    expect(useUi.getState().leftTab).toBe("changes");
    expect(row).toHaveAttribute("aria-current", "true");

    invokeMock.mockClear();
    await user.click(row);
    expect(useUi.getState().leftTab).toBe("history");
    expect(row).not.toHaveAttribute("aria-current");
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("switches buckets instead of closing for a partially staged file, then toggles closed in the active bucket", async () => {
    const user = userEvent.setup();
    invokeMock.mockResolvedValue({ path: "src/a.ts", status: "M", hunks: [], binary: false, truncated: false, add: 1, del: 0 });
    useUi.setState({ leftTab: "changes", changesAll: false });
    useRepo.setState({
      changes: { staged: [staged("src/a.ts")], unstaged: [staged("src/a.ts")], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: { path: "src/a.ts", source: "unstaged" },
    });
    render(
      <WorkingInspector
        onOpenChanges={(all) => useUi.setState({ leftTab: "changes", changesAll: !!all })}
      />,
    );

    const [unstagedRow, stagedRow] = screen.getAllByRole("button", { name: /a\.ts/ });
    expect(unstagedRow).toHaveAttribute("aria-current", "true");
    expect(stagedRow).not.toHaveAttribute("aria-current");

    // Clicking the Staged row switches buckets rather than closing.
    await user.click(stagedRow!);
    expect(useUi.getState().leftTab).toBe("changes");
    expect(useRepo.getState().selectedFile).toEqual({ path: "src/a.ts", source: "staged" });
    expect(unstagedRow).not.toHaveAttribute("aria-current");
    expect(stagedRow).toHaveAttribute("aria-current", "true");

    // Clicking the active Staged row again toggles closed back to the graph.
    await user.click(stagedRow!);
    expect(useUi.getState().leftTab).toBe("history");
    expect(stagedRow).not.toHaveAttribute("aria-current");
  });

  it("guards dirty inline diff edits with discard confirmation on toggle-close", async () => {
    const user = userEvent.setup();
    useUi.setState({ leftTab: "changes", changesAll: false });
    useRepo.setState({
      changes: { staged: [], unstaged: [staged("src/a.ts")], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: { path: "src/a.ts", source: "unstaged" },
      fileView: {
        surface: "diff",
        path: "src/a.ts",
        content: { text: "saved", size: 5, truncated: false, binary: false },
        loading: false,
        error: null,
        edit: { draft: "dirty", baseSize: 5, baseExpectedState: "s", saving: false, error: null },
      },
    });
    render(
      <WorkingInspector
        onOpenChanges={(all) => useUi.setState({ leftTab: "changes", changesAll: !!all })}
      />,
    );

    const row = screen.getByRole("button", { name: /a\.ts/ });
    expect(row).toHaveAttribute("aria-current", "true");

    await user.click(row);
    expect(useUi.getState().confirm).toBeTruthy();
    expect(useUi.getState().leftTab).toBe("changes");

    // Declining keeps the editor open and draft intact.
    act(() => useUi.setState({ confirm: null }));
    expect(useUi.getState().leftTab).toBe("changes");
    expect(useRepo.getState().fileView?.edit?.draft).toBe("dirty");

    // Confirming closes back to the graph.
    await user.click(row);
    act(() => useUi.getState().confirm!.onConfirm());
    expect(useUi.getState().leftTab).toBe("history");
    expect(useRepo.getState().fileView).toBeNull();
  });
});

afterEach(() => resetToDefaultLocale());

describe("FileContextMenu", () => {
  it("labels the discard item 'Discard changes' for an unstaged file", () => {
    useRepo.setState({
      changes: {
        staged: [],
        unstaged: [staged("src/a.ts")],
        conflicted: [],
        advanced: emptyAdvancedState,
      },
    });
    useUi.setState({ menu: { kind: MenuKind.File, state: { kind: FileMenuKind.Working, x: 10, y: 10, path: "src/a.ts", discard: { staged: false } } } });
    render(<FileContextMenu />);
    expect(screen.getByRole("menuitem", { name: "Discard changes" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Ignore…" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Full path" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "History" }));
    expect(screen.getByRole("menuitem", { name: "File history" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Blame" })).toBeInTheDocument();
  });

  it("adapts the discard label to 'Unstage & discard changes' for a staged file", () => {
    useRepo.setState({
      changes: {
        staged: [staged("src/a.ts")],
        unstaged: [],
        conflicted: [],
        advanced: emptyAdvancedState,
      },
    });
    useUi.setState({ menu: { kind: MenuKind.File, state: { kind: FileMenuKind.Working, x: 10, y: 10, path: "src/a.ts", discard: { staged: true } } } });
    render(<FileContextMenu />);
    expect(screen.getByRole("menuitem", { name: "Unstage & discard changes" })).toBeInTheDocument();
    // Ignore… is offered on every working-tree row, staged included (GL-337).
    expect(screen.getByRole("menuitem", { name: "Ignore…" })).toBeInTheDocument();
  });

  it("disables discard for a guarded working file", () => {
    useRepo.setState({
      changes: {
        staged: [],
        unstaged: [staged("docs/hidden.txt")],
        conflicted: [],
        advanced: {
          submodules: [],
          lfs: { detected: false, installed: null, issues: [] },
          sparseCheckout: { enabled: true, patterns: ["/*", "!/*/", "/src/"], truncated: false },
        },
      },
    });
    useUi.setState({ menu: { kind: MenuKind.File, state: { kind: FileMenuKind.Working, x: 10, y: 10, path: "docs/hidden.txt", discard: { staged: false } } } });
    render(<FileContextMenu />);

    const discard = screen.getByRole("menuitem", { name: "Discard changes" });
    expect(discard).toBeDisabled();
    expect(
      screen.getAllByText(
        "Outside sparse checkout. Expand the sparse checkout or use git add --sparse.",
      ).length,
    ).toBeGreaterThan(0);
  });

  it("omits the discard item for a committed file (copy-only menu)", () => {
    useUi.setState({ menu: { kind: MenuKind.File, state: { kind: FileMenuKind.Committed, x: 10, y: 10, path: "src/a.ts" } } });
    render(<FileContextMenu />);
    expect(screen.queryByRole("menuitem", { name: /discard/i })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Full path" })).toBeInTheDocument();
  });

  it("opens file history and blame from the context menu", () => {
    const openFileHistory = vi.fn(async () => {});
    useRepo.setState({ openFileHistory });
    useUi.setState({ menu: { kind: MenuKind.File, state: { kind: FileMenuKind.Committed, x: 10, y: 10, path: "src/a.ts" } } });
    const first = render(<FileContextMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: "History" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "File history" }));
    expect(openFileHistory).toHaveBeenCalledWith("src/a.ts");
    first.unmount();

    useUi.setState({ menu: { kind: MenuKind.File, state: { kind: FileMenuKind.Committed, x: 10, y: 10, path: "src/a.ts" } } });
    render(<FileContextMenu />);
    fireEvent.click(screen.getByRole("menuitem", { name: "History" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Blame" }));
    expect(openFileHistory).toHaveBeenCalledWith("src/a.ts", "blame");
  });
});

// The header exposes a whole-tree "Discard all" beside "review all →", reusing
// the WIP menu's preview → confirm → run flow so the destructive path is shared.
describe("WorkingInspector — discard all", () => {
  const preview: DiscardAllPreview = {
    summary: "Discards 1 file",
    details: [],
    warnings: [],
    expectedState: "discard-all-state-v1",
    expectedHeadBranch: "main",
    expectedHeadOid: "c1",
  };

  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "preview_discard_all") return Promise.resolve(preview);
      if (cmd === "discard_all") return Promise.resolve("Discarded all changes.");
      return Promise.resolve(null);
    });
    useRepo.setState({
      summary: { path: "/r", workdir: "/r", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
    });
  });

  it("previews and, on confirm, discards the whole working tree", async () => {
    const requestConfirm = vi.fn();
    useUi.setState({ requestConfirm });
    useRepo.setState({
      changes: { staged: [], unstaged: [staged("src/a.ts")], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: { path: "src/a.ts", source: "unstaged" },
    });

    render(<WorkingInspector onOpenChanges={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Discard all changes" }));

    await waitFor(() => expect(requestConfirm).toHaveBeenCalledTimes(1));
    const req = requestConfirm.mock.calls[0][0];
    expect(resolveText(req.confirmLabel)).toBe("Discard all");
    expect(req.danger).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("preview_discard_all", { path: "/r" });
    expect(invokeMock).not.toHaveBeenCalledWith("discard_all", expect.anything());

    act(() => req.onConfirm());
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("discard_all", {
      path: "/r",
      expectedState: "discard-all-state-v1",
      expectedHeadBranch: "main",
      expectedHeadOid: "c1",
    }));
  });

  it("hides Discard all when the working tree is clean", () => {
    useUi.setState({ requestConfirm: vi.fn() });
    useRepo.setState({
      changes: { staged: [], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: null,
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);
    expect(screen.queryByRole("button", { name: "Discard all changes" })).not.toBeInTheDocument();
  });

  it("does not discard when the confirmation is dismissed", async () => {
    const requestConfirm = vi.fn();
    useUi.setState({ requestConfirm });
    useRepo.setState({
      changes: { staged: [], unstaged: [staged("src/a.ts")], conflicted: [], advanced: emptyAdvancedState },
      selectedFile: { path: "src/a.ts", source: "unstaged" },
    });

    render(<WorkingInspector onOpenChanges={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Discard all changes" }));

    // The preview opens the confirm, but dismissing it (never calling onConfirm)
    // must leave the irreversible discard un-run.
    await waitFor(() => expect(requestConfirm).toHaveBeenCalledTimes(1));
    expect(invokeMock).toHaveBeenCalledWith("preview_discard_all", { path: "/r" });
    await act(async () => {
      await Promise.resolve();
    });
    expect(invokeMock).not.toHaveBeenCalledWith("discard_all", expect.anything());
  });

  it("disables Discard all when a bulk write is guarded", () => {
    const requestConfirm = vi.fn();
    useUi.setState({ requestConfirm });
    // Ordinary writes are allowed for this in-cone path, but whole-tree discard
    // cannot safely preserve the repository's skip-worktree entries.
    useRepo.setState({
      changes: {
        staged: [],
        unstaged: [staged("src/a.ts")],
        conflicted: [],
        advanced: {
          submodules: [],
          lfs: { detected: false, installed: null, issues: [] },
          sparseCheckout: { enabled: true, patterns: ["src/"], truncated: false },
        },
      },
      selectedFile: { path: "src/a.ts", source: "unstaged" },
    });

    render(<WorkingInspector onOpenChanges={() => {}} />);
    const button = screen.getByRole("button", { name: "Discard all changes" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute(
      "title",
      "Sparse checkout is enabled. Disable sparse checkout before using Discard all, or use the terminal.",
    );

    fireEvent.click(button);
    expect(invokeMock).not.toHaveBeenCalledWith("preview_discard_all", expect.anything());
    expect(requestConfirm).not.toHaveBeenCalled();
  });

  it("disables Discard all before the first commit", () => {
    const requestConfirm = vi.fn();
    useUi.setState({ requestConfirm });
    useRepo.setState({
      summary: {
        path: "/r",
        workdir: "/r",
        headBranch: "main",
        headOid: null,
        detached: false,
        unborn: true,
        isWorktree: false,
      },
      changes: {
        staged: [staged("first.txt")],
        unstaged: [],
        conflicted: [],
        advanced: emptyAdvancedState,
      },
      selectedFile: { path: "first.txt", source: "staged" },
    });

    render(<WorkingInspector onOpenChanges={() => {}} />);
    const button = screen.getByRole("button", { name: "Discard all changes" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute(
      "title",
      "Discard all is unavailable before the first commit. Unstage or remove files individually, or use the terminal.",
    );
    expect(invokeMock).not.toHaveBeenCalledWith("preview_discard_all", expect.anything());
  });
});
