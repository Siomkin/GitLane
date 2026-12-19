import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args?: unknown) => {
    if (command === "repository_stacks") return Promise.resolve([]);
    return invokeMock(command, args);
  },
}));

import {
  ForgeKind,
  MergeStepKind,
  MergeStepStatus,
  type MergeHistory,
  type RepoForge,
  type RepoSummary,
  type WorkingChanges,
} from "@/lib/api";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { isMac } from "@/lib/platform";
import { ShortcutId, matchesTerminalSafeShortcut } from "@/lib/shortcuts";
import { useRepo } from "@/store/repo";
import { usePulls } from "@/store/pulls";
import { useAccounts } from "@/store/accounts";
import { useUi } from "@/store/ui";
import { centerViewInputOf, deriveCenterView } from "@/store/centerView";
import { AiActionScopeKind } from "@/features/agents/ai-actions";
import { ChangedFileList } from "@/features/changes/file-list/ChangedFileList";
import { FileListView } from "@/features/changes/file-list/types";
import { CommitRow } from "@/features/graph/commit-row/CommitRow";
import { ActionBar } from "./action-bar/ActionBar";
import { TitleBar } from "./TitleBar";
import { YIELDED_NAV_VIEW_CASES } from "@/test/yieldedViewFixtures";

const SUMMARY: RepoSummary = {
  path: "/repo",
  workdir: "/repo",
  headBranch: "main",
  headOid: "abc1234",
  detached: false,
  unborn: false,
  isWorktree: false,
};

const FORGE: RepoForge = {
  hasRemote: true,
  kind: ForgeKind.GitHub,
  forge: "GitHub",
  host: "github.com",
  webUrl: "https://github.com/o/r",
};

const DIRTY: WorkingChanges = {
  staged: [],
  unstaged: [{ path: "a.txt", status: "M", add: 1, del: 0, binary: false }],
  conflicted: [],
  advanced: emptyAdvancedState,
};

/** The primary modifier as this platform's build resolves it. */
const mod = isMac ? { metaKey: true } : { ctrlKey: true };

/** Returns false when a handler called `preventDefault`. */
const press = (target: Document | HTMLElement, init: Record<string, unknown>) =>
  fireEvent.keyDown(target, { ...mod, ...init });

const loadRepo = vi.fn();
const push = vi.fn().mockResolvedValue(undefined);
// Some tests stub `returnToGraph`; the Search tests need the real one back.
const realReturnToGraph = useRepo.getState().returnToGraph;

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue([]);
  loadRepo.mockReset();
  push.mockClear();
  useRepo.setState({
    summary: SUMMARY,
    forge: FORGE,
    branches: [],
    worktrees: [],
    remotes: [],
    loading: false,
    fetchingPath: null,
    openPaths: ["/repo", "/other", "/third"],
    changes: DIRTY,
    graph: null,
    missingRepo: null,
    wipSelected: false,
    selectedCommit: null,
    selectedCommits: [],
    selectionAnchor: null,
    selectionDiff: null,
    rangeSwapped: false,
    inspectParentIndex: 0,
    stashes: [],
    loadRepo,
    push,
    returnToGraph: realReturnToGraph,
    compare: null,
    fileHistory: null,
    fileView: null,
    selectedFile: null,
    operation: null,
  });
  useUi.setState({
    leftTab: "history",
    changesAll: false,
    stackedReview: null,
    selectionView: "merged",
    navOpen: false,
    navPinned: false,
    navFocusSeq: 0,
    confirm: null,
    prompt: null,
    settingsOpen: false,
    repoSettingsOpen: false,
    createBranchOpen: false,
    onboardingOpen: false,
    recoveryOpen: false,
    createPrOpen: false,
    agentMessageOpen: false,
    aiActions: null,
    repoGroups: [],
    repoLabelsByIdentity: {},
    collapsedRepoGroups: [],
    shortcutOverrides: {},
  });
  usePulls.setState({ pullRequests: [] });
  useAccounts.setState({
    accounts: [],
    accountsError: null,
    accountsLoading: false,
    repoAccountRef: null,
    providerTokens: {},
    forgeAuth: [],
  });
});

/** The real app mounts both: the title bar owns tab switching, the toolbar owns
 *  the repository commands. */
const Chrome = () => (
  <>
    <TitleBar />
    <ActionBar />
  </>
);

describe("global shortcuts", () => {
  it("reviews all working changes on mod+Enter when the WIP row is selected", () => {
    useRepo.setState({ wipSelected: true });
    render(<Chrome />);

    expect(press(document, { code: "Enter" })).toBe(false);

    // The multi-file review, not the first file's diff.
    expect(useUi.getState().leftTab).toBe("changes");
    expect(useUi.getState().changesAll).toBe(true);
  });

  it("opens AI actions on mod+shift+A for the selected commit", () => {
    useRepo.setState({ selectedCommit: "c0ffee1", selectedCommits: ["c0ffee1"] });
    render(<Chrome />);

    expect(press(document, { code: "KeyA", shiftKey: true })).toBe(false);
    expect(useUi.getState().aiActions).toEqual({
      kind: AiActionScopeKind.Commits,
      commits: ["c0ffee1"],
    });
  });

  it("reviews the selected commit's files on mod+Enter", () => {
    useRepo.setState({ wipSelected: false, selectedCommit: "c0ffee1", selectedCommits: ["c0ffee1"] });
    render(<Chrome />);

    press(document, { code: "Enter" });

    expect(useUi.getState().stackedReview).toMatchObject({ kind: "commit", oid: "c0ffee1" });
  });

  it("reviews the displayed range on mod+Enter for a two-commit range selection (#692)", () => {
    // Non-root older pick (`parents: ["baseParent"]`): diff base is `baseParent`,
    // while the title displays the picked endpoints `olderab…newerab`, not the parent SHA.
    useUi.setState({ selectionView: "range" });
    useRepo.setState({
      wipSelected: false,
      selectedCommit: "newer",
      selectedCommits: ["newer", "older"],
      selectionDiff: { commits: ["newer", "older"], files: [], loading: false, error: null },
      graph: {
        commits: [
          {
            id: "newer",
            shortId: "newerab",
            summary: "newer commit",
            body: "",
            authorName: "Ada",
            authorEmail: "",
            timestamp: 2,
            parents: ["older"],
            lane: 0,
            row: 0,
            refs: [],
          },
          {
            id: "older",
            shortId: "olderab",
            summary: "older commit",
            body: "",
            authorName: "Ada",
            authorEmail: "",
            timestamp: 1,
            parents: ["baseParent"],
            lane: 0,
            row: 1,
            refs: [],
          },
          {
            id: "baseParent",
            shortId: "base123",
            summary: "base parent",
            body: "",
            authorName: "Ada",
            authorEmail: "",
            timestamp: 0,
            parents: [],
            lane: 0,
            row: 2,
            refs: [],
          },
        ],
        edges: [],
        laneCount: 1,
        wipLane: null,
        head: "newer",
        truncated: false,
      },
    });
    render(<Chrome />);

    press(document, { code: "Enter" });

    expect(useUi.getState().stackedReview).toMatchObject({
      kind: "range",
      base: "baseParent",
      head: "newer",
      title: "olderab…newerab",
    });
  });

  it("reviews a merge against the active non-first parent as a range", () => {
    useRepo.setState({
      wipSelected: false,
      selectedCommit: "mergeoid",
      selectedCommits: ["mergeoid"],
      inspectParentIndex: 1,
      graph: {
        commits: [
          {
            id: "mergeoid",
            shortId: "mergeoi",
            summary: "Merged develop into feature",
            body: "",
            authorName: "Ada",
            authorEmail: "ada@example.test",
            timestamp: 1,
            parents: ["featureoid", "developoid"],
            lane: 0,
            row: 0,
            refs: [],
          },
        ],
        edges: [],
        laneCount: 1,
        wipLane: null,
        head: "mergeoid",
        truncated: false,
      },
    });
    render(<Chrome />);

    press(document, { code: "Enter" });

    expect(useUi.getState().stackedReview).toMatchObject({
      kind: "range",
      base: "developoid",
      head: "mergeoid",
    });
  });

  it("titles a stash review with its message, not a bare oid", () => {
    // A stash row parks its oid in `selectedCommit` but is not a graph commit.
    useRepo.setState({
      wipSelected: false,
      selectedCommit: "stash1",
      selectedCommits: ["stash1"],
      stashes: [{ index: 0, oid: "stash1", message: "WIP on main", timestamp: 1, baseOid: null, baseTimestamp: null, context: [] }],
    });
    render(<Chrome />);

    press(document, { code: "Enter" });

    expect(useUi.getState().stackedReview).toMatchObject({ kind: "commit", oid: "stash1", title: "WIP on main" });
  });

  it("reviews a multi-commit selection as one merged diff", () => {
    useRepo.setState({ wipSelected: false, selectedCommit: "a1", selectedCommits: ["a1", "b2"] });
    render(<Chrome />);

    press(document, { code: "Enter" });

    expect(useUi.getState().stackedReview).toMatchObject({ kind: "selection", commits: ["a1", "b2"] });
  });

  it("switches repository tabs by index, with 9 selecting the last tab", () => {
    render(<Chrome />);

    press(document, { code: "Digit2" });
    expect(loadRepo).toHaveBeenCalledWith("/other");

    press(document, { code: "Digit9" });
    expect(loadRepo).toHaveBeenLastCalledWith("/third");
  });

  it("switches tabs in the order groups draw them, not the stored order", () => {
    // /repo and /third share a group, so the strip draws [repo third] [other]:
    // ⌘2 must reach /third, the second tab the user sees.
    useUi.setState({
      repoGroups: [{ id: "g1", name: "Acme", color: "blue" }],
      repoLabelsByIdentity: { "/repo": { groupId: "g1" }, "/third": { groupId: "g1" } },
    });
    render(<Chrome />);

    press(document, { code: "Digit2" });
    expect(loadRepo).toHaveBeenCalledWith("/third");

    press(document, { code: "Digit9" });
    expect(loadRepo).toHaveBeenLastCalledWith("/other");
  });

  it("skips the tabs a collapsed group folds away", () => {
    // Drawn as `[Acme collapsed: /repo /third] /other`, with /repo active — a
    // collapsed group still draws the active tab, so the order is [repo, other].
    useUi.setState({
      repoGroups: [{ id: "g1", name: "Acme", color: "blue" }],
      repoLabelsByIdentity: { "/repo": { groupId: "g1" }, "/third": { groupId: "g1" } },
      collapsedRepoGroups: ["g1"],
    });
    render(<Chrome />);

    press(document, { code: "Digit2" });
    expect(loadRepo).toHaveBeenCalledWith("/other");

    // ⌘9 is "the last tab", so it counts DRAWN tabs — three are open but only
    // two are drawn, and `openPaths.length - 1` would index past the end and
    // silently do nothing.
    loadRepo.mockClear();
    press(document, { code: "Digit9" });
    expect(loadRepo).toHaveBeenCalledWith("/other");

    // Stepping wraps between the two drawn tabs; /third is not one of them.
    loadRepo.mockClear();
    press(document, isMac ? { code: "BracketLeft", shiftKey: true } : { code: "PageUp" });
    expect(loadRepo).toHaveBeenCalledWith("/other");
    expect(loadRepo).not.toHaveBeenCalledWith("/third");
  });

  it("puts a collapsed group's tabs back in the order once it expands", () => {
    useUi.setState({
      repoGroups: [{ id: "g1", name: "Acme", color: "blue" }],
      repoLabelsByIdentity: { "/repo": { groupId: "g1" }, "/third": { groupId: "g1" } },
      collapsedRepoGroups: [],
    });
    render(<Chrome />);

    press(document, { code: "Digit2" });
    expect(loadRepo).toHaveBeenCalledWith("/third");
  });

  it("steps to the neighbouring tab, wrapping at the ends", () => {
    render(<Chrome />);

    // ⌘⇧[ on macOS; Ctrl+PgUp on Windows/Linux, where the bracket chord is
    // unreliable. From the first tab, previous wraps to the last.
    press(document, isMac ? { code: "BracketLeft", shiftKey: true } : { code: "PageUp" });

    expect(loadRepo).toHaveBeenCalledWith("/third");
  });

  it("returns to the graph on Home, the keyboard twin of the back button", () => {
    const returnToGraph = vi.fn();
    useRepo.setState({ returnToGraph });
    // A stacked review outranks the graph in `deriveCenterView`, so there is
    // something to come back from.
    useUi.setState({ stackedReview: { kind: "commit", oid: "c1", title: "Reviewing" } });
    render(<Chrome />);

    expect(fireEvent.keyDown(document, { code: "Home", key: "Home" })).toBe(false);

    expect(returnToGraph).toHaveBeenCalled();
  });

  it("leaves Home alone when the graph is already showing", () => {
    const returnToGraph = vi.fn();
    useRepo.setState({ returnToGraph });
    render(<Chrome />);

    // Nothing to return from — the key belongs to whatever else wants it.
    expect(fireEvent.keyDown(document, { code: "Home", key: "Home" })).toBe(true);
    expect(returnToGraph).not.toHaveBeenCalled();
  });

  it("switches the view with the shifted digits", () => {
    render(<Chrome />);

    press(document, { code: "Digit2", shiftKey: true });
    expect(useUi.getState().leftTab).toBe("pulls");

    press(document, { code: "Digit1", shiftKey: true });
    expect(useUi.getState().leftTab).toBe("history");
  });

  it("still switches tabs on the missing-repo screen, where there is no toolbar", () => {
    // GL-108: a repo that can't be loaded keeps its tab but renders no toolbar —
    // the keyboard is how you get off a broken tab.
    useRepo.setState({ summary: null, missingRepo: { path: "/repo", kind: "missing" } });
    render(<TitleBar />);

    press(document, { code: "Digit3" });

    expect(loadRepo).toHaveBeenCalledWith("/third");
  });
});

describe("shortcut precedence", () => {
  it("stands down while the user types in a text field", () => {
    render(
      <>
        <ActionBar />
        <textarea data-testid="editor" />
      </>,
    );

    expect(press(screen.getByTestId("editor"), { code: "Enter" })).toBe(true);

    expect(useUi.getState().leftTab).toBe("history");
  });

  it("stands down while a dialog is open", () => {
    render(<ActionBar />);
    useUi.setState({ confirm: { title: "Reset?", onConfirm: () => {} } });

    press(document, { code: "KeyP", shiftKey: true });

    expect(push).not.toHaveBeenCalled();
  });

  it("leaves the terminal its chords but keeps tab switching", () => {
    render(
      <>
        <Chrome />
        <div data-terminal-host>
          {/* xterm focuses a helper <textarea>, so the fixture must be one: a
              plain element would let the text-entry guard hide the bug where
              terminal-safe bindings never ran. */}
          <textarea data-testid="pty" />
        </div>
      </>,
    );
    const pty = screen.getByTestId("pty");

    // A branch shortcut would steal Ctrl+B from the shell.
    expect(press(pty, { code: "KeyB" })).toBe(true);
    expect(useUi.getState().createBranchOpen).toBe(false);

    expect(press(pty, { code: "Digit2" })).toBe(false);
    expect(loadRepo).toHaveBeenCalledWith("/other");

    // The terminal toggle is the other binding that must survive PTY focus
    // (⌘T on macOS; Ctrl+Shift+T on Windows/Linux so Ctrl+T stays with Bash).
    expect(press(pty, isMac ? { code: "KeyT" } : { code: "KeyT", shiftKey: true })).toBe(false);
    if (!isMac) {
      expect(press(pty, { code: "KeyT" })).toBe(true);
    }
  });

  it("toggles the terminal on a repository opened over SSH: it runs on the server", () => {
    useRepo.setState({ summary: { ...SUMMARY, path: "ssh://devbox/srv/app" } });
    render(<Chrome />);

    // fireEvent returns false once the binding ran and claimed the chord.
    expect(press(document, isMac ? { code: "KeyT" } : { code: "KeyT", shiftKey: true })).toBe(false);
  });

  it("stashes working changes on mod+Shift+S, but not while the repo is loading", () => {
    const stash = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({ stash, loading: true });
    render(<Chrome />);

    press(document, { code: "KeyS", shiftKey: true });
    expect(stash).not.toHaveBeenCalled();

    act(() => useRepo.setState({ loading: false }));
    expect(press(document, { code: "KeyS", shiftKey: true })).toBe(false);
    expect(stash).toHaveBeenCalledOnce();
  });

  it("stands down under the Create PR and agent-message modals", () => {
    render(<Chrome />);

    useUi.setState({ createPrOpen: true });
    press(document, { code: "KeyP", shiftKey: true });
    expect(push).not.toHaveBeenCalled();

    useUi.setState({ createPrOpen: false, agentMessageOpen: true });
    press(document, { code: "KeyP", shiftKey: true });
    expect(push).not.toHaveBeenCalled();
  });

  it("will not push when the toolbar button would be disabled", () => {
    // Nothing to push: the button disables on `!currentSync.canPush`, and the
    // shortcut must obey the same rule rather than starting a publish flow.
    useRepo.setState({
      branches: [
        {
          name: "main",
          kind: "local",
          target: "abc1234",
          isHead: true,
          upstream: "origin/main",
          remote: null,
          sync: { status: "upToDate", upstream: "origin/main", ahead: 0, behind: 0 },
        },
      ],
    });
    render(<Chrome />);

    expect(press(document, { code: "KeyP", shiftKey: true })).toBe(true);
    expect(push).not.toHaveBeenCalled();
  });

  it("lets a disabled binding fall through untouched", () => {
    useRepo.setState({ changes: { staged: [], unstaged: [], conflicted: [], advanced: emptyAdvancedState } });
    render(<ActionBar />);

    // No working changes, so the commit composer binding is inert — and must not
    // swallow the key on its way to whatever else might want it.
    expect(press(document, { code: "Enter" })).toBe(true);
    expect(useUi.getState().leftTab).toBe("history");
  });

  it("keeps global shortcuts active while navPinned is true and navOpen is false, and stands down whenever the floating overlay is open", () => {
    const returnToGraph = vi.fn();
    useRepo.setState({ returnToGraph });
    useUi.setState({ navPinned: true, navOpen: false, leftTab: "history" });
    render(<Chrome />);

    expect(press(document, { code: "KeyB" })).toBe(false);
    expect(useUi.getState().createBranchOpen).toBe(true);

    // Unpinned open overlay owns keyboard focus and blocks global bindings.
    act(() => useUi.setState({ createBranchOpen: false, navPinned: false, navOpen: true }));
    expect(press(document, { code: "KeyB" })).toBe(true);
    expect(useUi.getState().createBranchOpen).toBe(false);

    // Pinned with floating overlay visibly open in PRs: overlay owns the keyboard,
    // so workspace shortcuts like Home (BackToGraph) stand down.
    act(() => useUi.setState({ navPinned: true, navOpen: true, leftTab: "pulls" }));
    expect(fireEvent.keyDown(document, { code: "Home", key: "Home" })).toBe(true);
    expect(returnToGraph).not.toHaveBeenCalled();
  });
});

describe("OpenNavigator shortcut (pinned vs overlay)", () => {
  it("focuses the pinned sidebar search when docked in inspect mode without opening the overlay", () => {
    useUi.setState({ navPinned: true, navOpen: false, navFocusSeq: 0, leftTab: "history" });
    render(<Chrome />);

    expect(press(document, { code: "KeyF", altKey: true })).toBe(false);
    expect(useUi.getState().navFocusSeq).toBe(1);
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("opens the floating overlay when unpinned", () => {
    useUi.setState({ navPinned: false, navOpen: false, navFocusSeq: 0, leftTab: "history" });
    render(<Chrome />);

    expect(press(document, { code: "KeyF", altKey: true })).toBe(false);
    expect(useUi.getState().navOpen).toBe(true);
    expect(useUi.getState().navFocusSeq).toBe(0);
  });

  it.each(YIELDED_NAV_VIEW_CASES)(
    "opens the floating overlay when pinned in yielded $name view",
    ({ setup }) => {
      useUi.setState({ navPinned: true, navOpen: false, navFocusSeq: 0 });
      setup();
      render(<Chrome />);

      expect(press(document, { code: "KeyF", altKey: true })).toBe(false);
      expect(useUi.getState().navOpen).toBe(true);
      expect(useUi.getState().navFocusSeq).toBe(0);
    },
  );
});

describe("custom shortcut overrides dispatch", () => {
  it("triggers a rebound shortcut on its new chord and ignores its old default", () => {
    useUi.setState({
      shortcutOverrides: {
        [ShortcutId.Push]: { mod: true, alt: true, code: "KeyP" },
      },
    });
    render(<Chrome />);

    // Old default (mod+Shift+P) no longer triggers Push.
    expect(press(document, { code: "KeyP", shiftKey: true })).toBe(true);
    expect(push).not.toHaveBeenCalled();

    // New custom chord (mod+Alt+P) triggers Push.
    expect(press(document, { code: "KeyP", altKey: true })).toBe(false);
    expect(push).toHaveBeenCalledOnce();
  });

  it("triggers bare single-key bindings outside inputs and suppresses them inside inputs and terminal", () => {
    useUi.setState({
      shortcutOverrides: {
        [ShortcutId.ToggleTerminal]: { code: "KeyT" },
        [ShortcutId.NewBranch]: { code: "KeyN" },
      },
    });
    render(
      <>
        <Chrome />
        <input data-testid="field" />
        <div data-terminal-host>
          <textarea data-testid="pty" />
        </div>
      </>,
    );

    // Inside a text input: bare key stands down.
    expect(fireEvent.keyDown(screen.getByTestId("field"), { code: "KeyN" })).toBe(true);
    expect(useUi.getState().createBranchOpen).toBe(false);

    // Inside the focused terminal: even a TERMINAL_SAFE shortcut rebound to a
    // bare key stands down so typing 't' reaches the PTY.
    expect(fireEvent.keyDown(screen.getByTestId("pty"), { code: "KeyT" })).toBe(true);

    // Outside inputs and terminal: bare key triggers the command.
    expect(fireEvent.keyDown(document, { code: "KeyN" })).toBe(false);
    expect(useUi.getState().createBranchOpen).toBe(true);
  });

  it("ignores unassigned (null) shortcuts", () => {
    useRepo.setState({ selectedCommit: "c0ffee1", selectedCommits: ["c0ffee1"] });
    useUi.setState({
      shortcutOverrides: {
        [ShortcutId.AiActions]: null,
      },
    });
    render(<Chrome />);

    expect(press(document, { code: "KeyA", shiftKey: true })).toBe(true);
    expect(useUi.getState().aiActions).toBeNull();
  });

  it("preserves Ctrl+C for xterm shell input when ToggleTerminal is rebound to Ctrl+C, while Ctrl+Shift+T still toggles", () => {
    // Test runs with Linux UA (`isMac === false`), matching Windows/Linux Ctrl semantics.
    // Model xterm's textarea keydown handler (which runs before document and stops
    // propagation whenever attachCustomKeyEventHandler returns true).
    const ptyWrites: string[] = [];
    const onXtermKeyDown = (event: KeyboardEvent) => {
      const letXtermHandle = !matchesTerminalSafeShortcut(
        event,
        isMac,
        useUi.getState().shortcutOverrides,
      );
      if (!letXtermHandle) return;
      if (event.ctrlKey && !event.shiftKey && !event.altKey && event.code === "KeyC") {
        ptyWrites.push("\x03");
        event.preventDefault();
        event.stopPropagation();
      }
    };

    useUi.setState({
      terminalView: "open",
      shortcutOverrides: {
        [ShortcutId.ToggleTerminal]: { mod: true, code: "KeyC" },
      },
    });
    render(
      <>
        <Chrome />
        <div data-terminal-host>
          <textarea data-testid="pty" onKeyDown={(e) => onXtermKeyDown(e.nativeEvent)} />
        </div>
      </>,
    );
    const pty = screen.getByTestId("pty");

    // Outside the terminal: Ctrl+C toggles the terminal.
    expect(press(document, { code: "KeyC" })).toBe(false);
    expect(useUi.getState().terminalView).toBe("collapsed");

    // Reopen and focus inside xterm: Ctrl+C goes to the PTY as ETX, not GitLane.
    act(() => useUi.setState({ terminalView: "open" }));
    press(pty, { code: "KeyC" });
    expect(ptyWrites).toEqual(["\x03"]);
    expect(useUi.getState().terminalView).toBe("open");

    // Even if an event bubbles past xterm, useShortcutDispatch itself rejects Ctrl+C in terminal focus.
    const host = pty.parentElement!;
    expect(press(host, { code: "KeyC" })).toBe(true);
    expect(useUi.getState().terminalView).toBe("open");

    // Rebinding ToggleTerminal to Ctrl+Shift+T yields out of xterm to GitLane.
    act(() =>
      useUi.setState({
        shortcutOverrides: {
          [ShortcutId.ToggleTerminal]: { mod: true, shift: true, code: "KeyT" },
        },
      }),
    );
    expect(press(pty, { code: "KeyT", key: "T", shiftKey: true })).toBe(false);
    expect(useUi.getState().terminalView).toBe("collapsed");
    expect(ptyWrites).toEqual(["\x03"]);

    // Non-US layout: Ctrl+Shift+Slash producing `_` (C0 US) stays out of GitLane in terminal focus.
    act(() =>
      useUi.setState({
        terminalView: "open",
        shortcutOverrides: {
          [ShortcutId.ToggleTerminal]: { mod: true, shift: true, code: "Slash" },
        },
      }),
    );
    expect(press(host, { code: "Slash", key: "_", shiftKey: true })).toBe(true);
    expect(useUi.getState().terminalView).toBe("open");
  });

  it("dispatches custom global chords while ChangedFileList or CommitRow has focus", () => {
    const onSelectFile = vi.fn();
    const onSelectCommit = vi.fn();
    useUi.setState({
      shortcutOverrides: {
        [ShortcutId.Push]: { mod: true, code: "ArrowDown" },
        [ShortcutId.NewBranch]: { alt: true, code: "Enter" },
      },
    });
    render(
      <>
        <Chrome />
        <ChangedFileList
          files={[
            { path: "a.ts", status: "M", add: 1, del: 0, binary: false },
            { path: "b.ts", status: "M", add: 1, del: 0, binary: false },
          ]}
          view={FileListView.Path}
          activePath="a.ts"
          onSelect={onSelectFile}
        />
        <CommitRow
          commit={{
            id: "c1",
            shortId: "c1",
            summary: "initial commit",
            body: "",
            authorName: "Ada",
            authorEmail: "ada@example.test",
            timestamp: 1,
            parents: [],
            lane: 0,
            row: 0,
            refs: [
              { name: "main", kind: "branch" },
              { name: "origin/main", kind: "remote" },
            ],
          }}
          currentBranch="main"
          selected={false}
          focused={true}
          flash={false}
          dimmed={false}
          query=""
          top={0}
          rowHeight={34}
          graphColW={40}
          onSelect={onSelectCommit}
        />
      </>,
    );

    // Focused ChangedFileList: Ctrl/Cmd+ArrowDown dispatches Push instead of navigating files.
    const fileList = screen.getByRole("list");
    fileList.focus();
    expect(press(fileList, { code: "ArrowDown", key: "ArrowDown" })).toBe(false);
    expect(push).toHaveBeenCalledOnce();
    expect(onSelectFile).not.toHaveBeenCalled();

    // Unmodified ArrowDown still navigates ChangedFileList.
    expect(fireEvent.keyDown(fileList, { code: "ArrowDown", key: "ArrowDown" })).toBe(false);
    expect(onSelectFile).toHaveBeenCalledWith("b.ts");

    // Focused CommitRow: Alt+Enter dispatches NewBranch instead of selecting the commit.
    const commitRow = screen.getByRole("button", { name: /initial commit/i });
    commitRow.focus();
    expect(fireEvent.keyDown(commitRow, { code: "Enter", key: "Enter", altKey: true })).toBe(false);
    expect(useUi.getState().createBranchOpen).toBe(true);
    expect(onSelectCommit).not.toHaveBeenCalled();

    // Focused nested CombinedRefPill inside CommitRow: Alt+Enter bubbles to global dispatch
    // without splitting/toggling the pill, while bare Enter still toggles the pill.
    act(() => useUi.setState({ createBranchOpen: false }));
    const pill = screen.getByRole("button", { name: /main — local \+ 1 remote in sync/i });
    pill.focus();
    expect(fireEvent.keyDown(pill, { code: "Enter", key: "Enter", altKey: true })).toBe(false);
    expect(useUi.getState().createBranchOpen).toBe(true);
    expect(screen.getByRole("button", { name: /main — local \+ 1 remote in sync/i })).toBeInTheDocument();

    act(() => useUi.setState({ createBranchOpen: false }));
    expect(fireEvent.keyDown(pill, { code: "Enter", key: "Enter" })).toBe(false);
    expect(useUi.getState().createBranchOpen).toBe(false);
    expect(screen.queryByRole("button", { name: /main — local \+ 1 remote in sync/i })).not.toBeInTheDocument();

    // Numeric keypad binding (Num Lock on) runs NewBranch even while ChangedFileList is focused,
    // while keypad Up/Down with Num Lock off navigates the list without triggering NewBranch.
    onSelectFile.mockClear();
    act(() =>
      useUi.setState({
        createBranchOpen: false,
        shortcutOverrides: { [ShortcutId.NewBranch]: { code: "Numpad8" } },
      }),
    );
    fileList.focus();
    expect(fireEvent.keyDown(fileList, { code: "Numpad8", key: "8" })).toBe(false);
    expect(useUi.getState().createBranchOpen).toBe(true);
    expect(onSelectFile).not.toHaveBeenCalled();

    act(() => useUi.setState({ createBranchOpen: false }));
    expect(fireEvent.keyDown(fileList, { code: "Numpad2", key: "ArrowDown" })).toBe(false);
    expect(onSelectFile).toHaveBeenCalledWith("b.ts");
    expect(useUi.getState().createBranchOpen).toBe(false);
  });
});

describe("TitleBar Search", () => {
  it("opens the quick history search on the history view", () => {
    useRepo.setState({ openPaths: ["/repo"] });
    useUi.setState({ leftTab: "pulls", histSearchOpen: false });
    render(<TitleBar />);

    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(useUi.getState()).toMatchObject({ leftTab: "history", histSearchOpen: true });

    // A second click leaves an open search open (it never toggles it shut).
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(useUi.getState().histSearchOpen).toBe(true);
  });

  it("returns to the graph from a stacked review with the search open", () => {
    useRepo.setState({ openPaths: ["/repo"] });
    useUi.setState({
      histSearchOpen: false,
      stackedReview: { kind: "commit", oid: "c1", title: "Reviewing" },
    });
    render(<TitleBar />);

    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(deriveCenterView(centerViewInputOf(useRepo.getState(), useUi.getState()))).toBe(
      "history",
    );
    expect(useUi.getState().histSearchOpen).toBe(true);
  });
});

describe("merge history undo/redo shortcuts", () => {
  const A = "a".repeat(40);
  const B = "b".repeat(40);
  const HISTORY: MergeHistory = {
    branch: "main",
    headOid: A,
    steps: [
      {
        beforeOid: B,
        afterOid: A,
        beforeShort: "bbbbbbb",
        afterShort: "aaaaaaa",
        source: "feature",
        kind: MergeStepKind.MergeCommit,
        status: MergeStepStatus.Active,
        timestamp: 1700000000,
        beforeAvailable: true,
        afterAvailable: true,
      },
    ],
    backIndex: 0,
    forwardIndex: null,
    forwardBlockedByGc: false,
    backRequiresConfirm: false,
    truncated: false,
  };

  it("dispatches MergeBack on mod+Z and MergeForward on mod+shift+Z when enabled", async () => {
    const stepMergeHistory = vi.fn().mockResolvedValue({ status: "applied", output: "" });
    useRepo.setState({
      summary: { ...SUMMARY, headOid: A },
      changes: { staged: [], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
      operation: null,
      mergeHistory: HISTORY,
      mergeHistoryError: null,
      stepMergeHistory,
    });
    render(<ActionBar />);

    expect(press(document, { code: "KeyZ" })).toBe(false);
    expect(stepMergeHistory).toHaveBeenCalledWith(B, "back");
    // Wait for the step promise's finally() to clear `busy`.
    await waitFor(() => {
      expect(press(document, { code: "KeyZ", shiftKey: true })).toBe(true);
    });

    // Disabled forward falls through untouched without swallowing.
    stepMergeHistory.mockClear();
    expect(press(document, { code: "KeyZ", shiftKey: true })).toBe(true);
    expect(stepMergeHistory).not.toHaveBeenCalled();

    // Once Forward is available, mod+shift+Z triggers Forward.
    act(() =>
      useRepo.setState({
        summary: { ...SUMMARY, headOid: B },
        mergeHistory: {
          ...HISTORY,
          headOid: B,
          backIndex: null,
          forwardIndex: 0,
          steps: [{ ...HISTORY.steps[0], status: MergeStepStatus.Undone }],
        },
      }),
    );
    await waitFor(() => {
      expect(press(document, { code: "KeyZ", shiftKey: true })).toBe(false);
    });
    expect(stepMergeHistory).toHaveBeenCalledWith(A, "forward");
  });

  it("yields mod+Z in inputs, textareas, contenteditable, overlays, and terminals", () => {
    const stepMergeHistory = vi.fn().mockResolvedValue({ status: "applied", output: "" });
    useRepo.setState({
      summary: { ...SUMMARY, headOid: A },
      changes: { staged: [], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
      operation: null,
      mergeHistory: HISTORY,
      mergeHistoryError: null,
      stepMergeHistory,
    });
    render(
      <>
        <ActionBar />
        <input data-testid="inp" />
        <textarea data-testid="ta" />
        <div contentEditable data-testid="ce" suppressContentEditableWarning />
        <div data-terminal-host>
          <textarea data-testid="term" />
        </div>
      </>,
    );

    expect(press(screen.getByTestId("inp"), { code: "KeyZ" })).toBe(true);
    expect(press(screen.getByTestId("ta"), { code: "KeyZ" })).toBe(true);
    expect(press(screen.getByTestId("ce"), { code: "KeyZ" })).toBe(true);
    expect(press(screen.getByTestId("term"), { code: "KeyZ" })).toBe(true);

    act(() => useUi.setState({ confirm: { title: "Busy?", onConfirm: () => {} } }));
    expect(press(document, { code: "KeyZ" })).toBe(true);

    expect(stepMergeHistory).not.toHaveBeenCalled();
  });
});
