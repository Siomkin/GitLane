import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const shellMock = vi.hoisted(() => ({ view: "history", leftPanelThrows: false, conflictThrows: false }));

vi.mock("./app-shell", () => ({
  AppOverlays: () => null,
  CenterWorkspace: () => <div>Repository workspace</div>,
  ErrorBanner: () => null,
  useAppBootstrap: vi.fn(),
  useCenterView: () => shellMock.view,
}));
vi.mock("./components/chrome/action-bar", () => ({
  ActionBar: () => (
    <button type="button" data-nav-trigger="" onClick={() => useUi.getState().toggleNav()}>
      <span>Branch trigger</span>
    </button>
  ),
}));
vi.mock("./components/chrome/TitleBar", () => ({ TitleBar: () => null }));
vi.mock("./components/chrome/WindowResizeHandles", () => ({ WindowResizeHandles: () => null }));
vi.mock("./features/terminal/TerminalPanel", () => ({ TerminalLayer: () => null }));
vi.mock("./features/missing-repo", () => ({
  MissingRepoScreen: () => <div>Missing repository recovery</div>,
}));
vi.mock("./features/onboarding", () => ({
  ONBOARDING_MODE: { Inline: "inline", Overlay: "overlay" },
  RepoOnboarding: ({ mode }: { mode: string }) => (
    <div>{mode === "overlay" ? "Onboarding overlay" : "Repository onboarding"}</div>
  ),
}));
vi.mock("./features/pull-requests/left-panel/LeftPanel", () => ({
  LeftPanel: () => {
    if (shellMock.leftPanelThrows) throw new Error("list exploded");
    return <div>PR list</div>;
  },
}));
vi.mock("./features/conflicts", () => ({
  OperationAdvisoryBanner: () => null,
  ConflictWorkspace: () => {
    if (shellMock.conflictThrows) throw new Error("editor exploded");
    return <div>Conflict workspace</div>;
  },
}));
vi.mock("./features/changes/right-panel/RightPanel", () => ({ RightPanel: () => <div>Right inspector panel</div> }));
vi.mock("./features/changes/right-panel/RightPanelRail", () => ({
  RightPanelRail: () => (
    <button type="button" onClick={() => useUi.getState().setRightPanelCollapsed(false)}>
      Collapsed inspector rail
    </button>
  ),
}));
vi.mock("./hooks/useResolvedTheme", () => ({ useResolvedTheme: () => "light" }));
vi.mock("./hooks/useAutoFetch", () => ({ useAutoFetch: vi.fn() }));
vi.mock("./hooks/useRemoteSessionEvents", () => ({ useRemoteSessionEvents: vi.fn() }));

import App from "./App";
import { OPENING_OVERLAY_DELAY_MS } from "./app-shell/OpeningOverlay";
import { shellLayoutColumns } from "./app-shell/shellLayout";
import { SHELL_VIEW, shellView } from "./app-shell/shellView";
import { SESSION_RESTORE_PHASE, useRepo } from "./store/repo";
import { useUi } from "./store/ui";
import { useRemoteSessions } from "./store/remoteSessions";
import type { RepoSummary } from "./lib/api";

const summary: RepoSummary = {
  path: "/repo",
  workdir: "/repo",
  headBranch: "main",
  headOid: null,
  detached: false,
  unborn: false,
  isWorktree: false,
};

describe("shellView", () => {
  it.each([
    {
      name: "workspace",
      state: { hasSummary: true, hasMissingRepo: false, restoringSession: false, onboardingOpen: false },
      view: SHELL_VIEW.Workspace,
      onboardingOverlay: false,
    },
    {
      name: "workspace over a still-restoring session",
      state: { hasSummary: true, hasMissingRepo: false, restoringSession: true, onboardingOpen: false },
      view: SHELL_VIEW.Workspace,
      onboardingOverlay: false,
    },
    {
      name: "missing",
      state: { hasSummary: false, hasMissingRepo: true, restoringSession: false, onboardingOpen: false },
      view: SHELL_VIEW.Missing,
      onboardingOverlay: false,
    },
    {
      name: "missing over a still-restoring session",
      state: { hasSummary: false, hasMissingRepo: true, restoringSession: true, onboardingOpen: false },
      view: SHELL_VIEW.Missing,
      onboardingOverlay: false,
    },
    {
      name: "restoring",
      state: { hasSummary: false, hasMissingRepo: false, restoringSession: true, onboardingOpen: false },
      view: SHELL_VIEW.Restoring,
      onboardingOverlay: false,
    },
    {
      name: "onboarding",
      state: { hasSummary: false, hasMissingRepo: false, restoringSession: false, onboardingOpen: false },
      view: SHELL_VIEW.Onboarding,
      onboardingOverlay: false,
    },
    {
      name: "onboarding ignores onboardingOpen in the inline arm",
      state: { hasSummary: false, hasMissingRepo: false, restoringSession: false, onboardingOpen: true },
      view: SHELL_VIEW.Onboarding,
      onboardingOverlay: false,
    },
    {
      name: "overlay over workspace",
      state: { hasSummary: true, hasMissingRepo: false, restoringSession: false, onboardingOpen: true },
      view: SHELL_VIEW.Workspace,
      onboardingOverlay: true,
    },
    {
      name: "overlay over missing",
      state: { hasSummary: false, hasMissingRepo: true, restoringSession: false, onboardingOpen: true },
      view: SHELL_VIEW.Missing,
      onboardingOverlay: true,
    },
  ])("derives $name", ({ state, view, onboardingOverlay }) => {
    expect(shellView(state)).toEqual({ view, onboardingOverlay });
  });
});

describe("App startup repository restoration", () => {
  beforeEach(() => {
    useRepo.setState({
      summary: null,
      missingRepo: null,
      sessionRestorePhase: SESSION_RESTORE_PHASE.Complete,
    });
    useUi.setState({ onboardingOpen: false });
  });

  it.each([SESSION_RESTORE_PHASE.Pending, SESSION_RESTORE_PHASE.Restoring])(
    "shows a neutral loading state instead of onboarding while restoration is %s",
    (sessionRestorePhase) => {
      useRepo.setState({ sessionRestorePhase });

      render(<App />);

      expect(screen.getByText("Restoring workspace…")).toBeInTheDocument();
      expect(screen.queryByText("Repository onboarding")).not.toBeInTheDocument();
    },
  );

  it("shows the repository shell when its summary lands during restoration", () => {
    useRepo.setState({
      summary,
      sessionRestorePhase: SESSION_RESTORE_PHASE.Restoring,
    });

    render(<App />);

    expect(screen.getByText("Repository workspace")).toBeInTheDocument();
    expect(screen.queryByText("Restoring workspace…")).not.toBeInTheDocument();
    expect(screen.queryByText("Repository onboarding")).not.toBeInTheDocument();
  });

  it("shows missing-repository recovery when it lands during restoration", () => {
    useRepo.setState({
      missingRepo: { path: "/gone", kind: "missing" },
      sessionRestorePhase: SESSION_RESTORE_PHASE.Restoring,
    });

    render(<App />);

    expect(screen.getByText("Missing repository recovery")).toBeInTheDocument();
    expect(screen.queryByText("Restoring workspace…")).not.toBeInTheDocument();
    expect(screen.queryByText("Repository onboarding")).not.toBeInTheDocument();
  });

  it("shows onboarding after startup resolves without a repository", () => {
    useRepo.setState({ sessionRestorePhase: SESSION_RESTORE_PHASE.Complete });

    render(<App />);

    expect(screen.getByText("Repository onboarding")).toBeInTheDocument();
    expect(screen.queryByText("Restoring workspace…")).not.toBeInTheDocument();
  });

  it("names the SSH host and phase, with Cancel, once the restored open outlasts the delay", () => {
    vi.useFakeTimers();
    try {
      useRemoteSessions.setState({ byOrigin: { "ssh://devbox": { state: "connecting" } }, connections: [] });
      useRepo.setState({
        sessionRestorePhase: SESSION_RESTORE_PHASE.Opening,
        pendingOpen: { path: "ssh://devbox/srv/api", tab: "ssh://devbox/srv/api" },
      });

      render(<App />);

      // A quick open never gets past this: no Cancel flashes on a local restore.
      expect(screen.getByText("Restoring workspace…")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

      act(() => void vi.advanceTimersByTime(OPENING_OVERLAY_DELAY_MS));

      expect(screen.getByText("Connecting to devbox…")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
      expect(screen.queryByText("Restoring workspace…")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls through to onboarding once the restored open is cancelled", () => {
    useRepo.setState({ sessionRestorePhase: SESSION_RESTORE_PHASE.Opening, pendingOpen: null });

    render(<App />);

    expect(screen.getByText("Repository onboarding")).toBeInTheDocument();
    expect(screen.queryByText("Restoring workspace…")).not.toBeInTheDocument();
  });
});

describe("App shell views from derived mode", () => {
  beforeEach(() => {
    useRepo.setState({
      summary: null,
      missingRepo: null,
      sessionRestorePhase: SESSION_RESTORE_PHASE.Complete,
    });
    useUi.setState({ onboardingOpen: false });
  });

  it("renders the workspace view when a repo summary is present", () => {
    useRepo.setState({ summary });

    render(<App />);

    expect(screen.getByText("Repository workspace")).toBeInTheDocument();
    expect(screen.queryByText("Missing repository recovery")).not.toBeInTheDocument();
    expect(screen.queryByText("Restoring workspace…")).not.toBeInTheDocument();
    expect(screen.queryByText("Repository onboarding")).not.toBeInTheDocument();
  });

  it("renders the missing view when the repo path no longer resolves", () => {
    useRepo.setState({ missingRepo: { path: "/gone", kind: "missing" } });

    render(<App />);

    expect(screen.getByText("Missing repository recovery")).toBeInTheDocument();
    expect(screen.queryByText("Repository workspace")).not.toBeInTheDocument();
    expect(screen.queryByText("Restoring workspace…")).not.toBeInTheDocument();
    expect(screen.queryByText("Repository onboarding")).not.toBeInTheDocument();
  });

  it("renders the restoring view while the session is restoring with no repo", () => {
    useRepo.setState({ sessionRestorePhase: SESSION_RESTORE_PHASE.Restoring });

    render(<App />);

    expect(screen.getByText("Restoring workspace…")).toBeInTheDocument();
    expect(screen.queryByText("Repository workspace")).not.toBeInTheDocument();
    expect(screen.queryByText("Missing repository recovery")).not.toBeInTheDocument();
    expect(screen.queryByText("Repository onboarding")).not.toBeInTheDocument();
  });

  it("renders the onboarding view when startup resolved with no repository", () => {
    render(<App />);

    expect(screen.getByText("Repository onboarding")).toBeInTheDocument();
    expect(screen.queryByText("Onboarding overlay")).not.toBeInTheDocument();
    expect(screen.queryByText("Repository workspace")).not.toBeInTheDocument();
    expect(screen.queryByText("Missing repository recovery")).not.toBeInTheDocument();
    expect(screen.queryByText("Restoring workspace…")).not.toBeInTheDocument();
  });

  it("renders onboarding as an overlay over the workspace when raised from the tab strip", () => {
    useRepo.setState({ summary });
    useUi.setState({ onboardingOpen: true });

    render(<App />);

    expect(screen.getByText("Repository workspace")).toBeInTheDocument();
    expect(screen.getByText("Onboarding overlay")).toBeInTheDocument();
    expect(screen.queryByText("Repository onboarding")).not.toBeInTheDocument();
  });

  it("renders onboarding as an overlay over the missing-repo view", () => {
    useRepo.setState({ missingRepo: { path: "/gone", kind: "missing" } });
    useUi.setState({ onboardingOpen: true });

    render(<App />);

    expect(screen.getByText("Missing repository recovery")).toBeInTheDocument();
    expect(screen.getByText("Onboarding overlay")).toBeInTheDocument();
  });

  it("does not raise an overlay when onboardingOpen is set in the no-repo start state", () => {
    useUi.setState({ onboardingOpen: true });

    render(<App />);

    expect(screen.getByText("Repository onboarding")).toBeInTheDocument();
    expect(screen.queryByText("Onboarding overlay")).not.toBeInTheDocument();
  });
});

describe("App PRs layout", () => {
  beforeEach(() => {
    shellMock.view = "pulls";
    useRepo.setState({
      summary,
      missingRepo: null,
      sessionRestorePhase: SESSION_RESTORE_PHASE.Complete,
    });
    useUi.setState({ onboardingOpen: false });
  });
  afterEach(() => {
    shellMock.view = "history";
    shellMock.leftPanelThrows = false;
  });

  it("contains a PR-list crash to the list and keeps the workspace", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    shellMock.leftPanelThrows = true;

    render(<App />);

    expect(screen.getByRole("alert")).toHaveTextContent("The pull request list hit an error.");
    expect(screen.getByText("Repository workspace")).toBeInTheDocument();
  });
});

describe("App branch sidebar and navigator overlay", () => {
  beforeEach(() => {
    shellMock.view = "history";
    useRepo.setState({
      summary,
      missingRepo: null,
      branches: [],
      worktrees: [],
      stashes: [],
      graph: null,
      sessionRestorePhase: SESSION_RESTORE_PHASE.Complete,
    });
    useUi.setState({
      onboardingOpen: false,
      navPinned: false,
      navOpen: false,
      navFocusSeq: 0,
      navSidebarWidth: 300,
      leftWidth: 340,
      rightWidth: 440,
      menu: null,
      confirm: null,
      prompt: null,
      createBranchOpen: false,
      deleteWorktree: null,
      handoff: null,
    });
  });

  afterEach(() => {
    shellMock.view = "history";
  });

  it("renders BranchSidebar + Resizer with a 3-column grid when navPinned is true in inspect mode", () => {
    useUi.setState({ navPinned: true, navSidebarWidth: 320, rightWidth: 440 });
    const { container } = render(<App />);

    expect(screen.getByRole("complementary", { name: "Branch sidebar" })).toBeInTheDocument();
    expect(screen.getByText("Repository workspace")).toBeInTheDocument();

    const grid = container.querySelector(".grid.min-h-0.flex-1") as HTMLElement;
    expect(grid.style.gridTemplateColumns).toBe(
      shellLayoutColumns("inspect-pinned", { leftWidth: 340, rightWidth: 440, navSidebarWidth: 320 }),
    );

    const separators = screen.getAllByRole("separator", { name: "Resize panels" });
    expect(separators).toHaveLength(2);
    fireEvent.keyDown(separators[0], { key: "ArrowRight" });
    expect(useUi.getState().navSidebarWidth).toBe(336);
  });

  it("preserves the CenterWorkspace DOM instance when toggling navPinned without remounting", () => {
    useUi.setState({ navPinned: false });
    render(<App />);

    const workspaceEl = screen.getByText("Repository workspace");

    act(() => useUi.setState({ navPinned: true }));
    expect(screen.getByRole("complementary", { name: "Branch sidebar" })).toBeInTheDocument();
    expect(screen.getByText("Repository workspace")).toBe(workspaceEl);

    act(() => useUi.setState({ navPinned: false }));
    expect(screen.queryByRole("complementary", { name: "Branch sidebar" })).not.toBeInTheDocument();
    expect(screen.getByText("Repository workspace")).toBe(workspaceEl);
  });

  it("yields cleanly in pulls and conflict views when navPinned is true without duplicating sidebars", () => {
    useUi.setState({ navPinned: true, leftWidth: 340, rightWidth: 440, navSidebarWidth: 300 });
    shellMock.view = "pulls";
    const { container, rerender } = render(<App />);

    expect(screen.getByText("PR list")).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Branch sidebar" })).not.toBeInTheDocument();
    const grid = container.querySelector(".grid.min-h-0.flex-1") as HTMLElement;
    expect(grid.style.gridTemplateColumns).toBe("340px 6px minmax(0,1fr)");

    shellMock.view = "conflict";
    act(() => useRepo.setState({ operation: { kind: "merge", canSkip: false, files: [] } }));
    rerender(<App />);
    expect(screen.queryByText("PR list")).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Branch sidebar" })).not.toBeInTheDocument();
    // The conflict workspace takes the whole body: there are no columns at all.
    expect(screen.getByText("Conflict workspace")).toBeInTheDocument();
    expect(grid).not.toBeInTheDocument();

    // Minimized, it stays above the browsing grid.
    shellMock.view = "history";
    rerender(<App />);
    expect(screen.getByText("Conflict workspace")).toBeInTheDocument();
    act(() => useRepo.setState({ operation: null }));
    rerender(<App />);
    expect(screen.getByRole("complementary", { name: "Branch sidebar" })).toBeInTheDocument();
    expect((container.querySelector(".grid.min-h-0.flex-1") as HTMLElement).style.gridTemplateColumns).toBe(
      shellLayoutColumns("inspect-pinned", { leftWidth: 340, rightWidth: 440, navSidebarWidth: 300 }),
    );
  });

  it("keeps the app usable when the conflict workspace crashes", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    shellMock.view = "conflict";
    shellMock.conflictThrows = true;
    act(() => useRepo.setState({ operation: { kind: "merge", canSkip: false, files: [] } }));
    render(<App />);
    expect(screen.getByText("Branch trigger")).toBeInTheDocument();
    expect(screen.getByText(/editor exploded/)).toBeInTheDocument();

    shellMock.conflictThrows = false;
    fireEvent.click(screen.getByRole("button", { name: /retry|try again/i }));
    expect(screen.getByText("Conflict workspace")).toBeInTheDocument();
    act(() => useRepo.setState({ operation: null }));
    consoleError.mockRestore();
  });

  it("yields the docked sidebar on non-history views, allows opening the floating overlay, and auto-closes it when returning to history", () => {
    useUi.setState({ navPinned: true, navOpen: false, leftWidth: 340, rightWidth: 440, navSidebarWidth: 300 });
    shellMock.view = "changes";
    const { container, rerender } = render(<App />);

    // Docked sidebar yields in changes view while preserving navPinned.
    expect(useUi.getState().navPinned).toBe(true);
    expect(screen.queryByRole("complementary", { name: "Branch sidebar" })).not.toBeInTheDocument();
    const grid = container.querySelector(".grid.min-h-0.flex-1") as HTMLElement;
    expect(grid.style.gridTemplateColumns).toBe(
      shellLayoutColumns("inspect", { leftWidth: 340, rightWidth: 440, navSidebarWidth: 300 }),
    );

    // Clicking the branch trigger opens the floating overlay without squeezing grid columns.
    fireEvent.click(screen.getByText("Branch trigger"));
    expect(useUi.getState().navOpen).toBe(true);
    expect(container.querySelector("[data-nav-overlay]")).not.toBeNull();
    expect(screen.queryByRole("complementary", { name: "Branch sidebar" })).not.toBeInTheDocument();

    // Returning to history auto-closes the floating overlay and restores the docked sidebar.
    shellMock.view = "history";
    rerender(<App />);
    expect(useUi.getState().navOpen).toBe(false);
    expect(useUi.getState().navPinned).toBe(true);
    expect(container.querySelector("[data-nav-overlay]")).toBeNull();
    expect(screen.getByRole("complementary", { name: "Branch sidebar" })).toBeInTheDocument();
    expect(grid.style.gridTemplateColumns).toBe(
      shellLayoutColumns("inspect-pinned", { leftWidth: 340, rightWidth: 440, navSidebarWidth: 300 }),
    );
  });

  it("keeps overlay and docked sidebar mutually exclusive when returning from PRs and does not replay stale focusNavSearch", () => {
    useUi.setState({ navPinned: true, navOpen: false, navFocusSeq: 2 });
    shellMock.view = "pulls";
    const { container, rerender } = render(<App />);

    // Opening the floating overlay while in PRs mounts only the overlay.
    act(() => useUi.setState({ navOpen: true }));
    expect(container.querySelector("[data-nav-overlay]")).not.toBeNull();
    expect(screen.queryByRole("complementary", { name: "Branch sidebar" })).not.toBeInTheDocument();

    // Returning to Commits clears navOpen, unmounts the overlay, mounts only
    // the docked sidebar, and does NOT replay the earlier navFocusSeq focus request.
    shellMock.view = "history";
    rerender(<App />);

    expect(useUi.getState().navOpen).toBe(false);
    expect(container.querySelector("[data-nav-overlay]")).toBeNull();
    const sidebar = screen.getByRole("complementary", { name: "Branch sidebar" });
    expect(sidebar).toBeInTheDocument();
    const searchInput = screen.getByPlaceholderText("Search all refs");
    expect(sidebar.contains(searchInput)).toBe(true);
    expect(document.activeElement).not.toBe(searchInput);
  });

  it("mounts BranchNavigatorOverlay over the workspace without squeezing grid columns and toggles cleanly via trigger", () => {
    useUi.setState({ navPinned: false, navOpen: true, rightWidth: 440 });
    const { container } = render(<App />);

    const overlay = container.querySelector("[data-nav-overlay]") as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(screen.queryByRole("complementary", { name: "Branch sidebar" })).not.toBeInTheDocument();

    // Grid stays at the unpinned 2-column template — the floating overlay does not reflow it.
    const grid = container.querySelector(".grid.min-h-0.flex-1") as HTMLElement;
    expect(grid.style.gridTemplateColumns).toBe("minmax(0,1fr) 6px clamp(280px, 34vw, 440px)");
    expect(grid.contains(overlay)).toBe(false);

    // Pressing and clicking the [data-nav-trigger] button closes cleanly without a close-then-reopen race.
    const triggerLabel = screen.getByText("Branch trigger");
    fireEvent.mouseDown(triggerLabel);
    expect(useUi.getState().navOpen).toBe(true);
    fireEvent.click(triggerLabel);
    expect(useUi.getState().navOpen).toBe(false);
    expect(container.querySelector("[data-nav-overlay]")).toBeNull();

    // Clicking again reopens the overlay.
    fireEvent.mouseDown(triggerLabel);
    fireEvent.click(triggerLabel);
    expect(useUi.getState().navOpen).toBe(true);
    expect(container.querySelector("[data-nav-overlay]")).not.toBeNull();
  });

  it("collapses RightPanel into the 44px RightPanelRail via the seam button and expands back to saved width", () => {
    useUi.setState({ navPinned: false, rightWidth: 440, rightPanelCollapsed: false });
    const { container } = render(<App />);

    const grid = container.querySelector(".grid.min-h-0.flex-1") as HTMLElement;
    expect(screen.getByText("Right inspector panel")).toBeInTheDocument();
    expect(grid.style.gridTemplateColumns).toBe("minmax(0,1fr) 6px clamp(280px, 34vw, 440px)");

    // Clicking the hover-reveal collapse button on the right resizer folds to the 44px rail.
    fireEvent.click(screen.getByRole("button", { name: "Collapse inspector panel" }));
    expect(useUi.getState().rightPanelCollapsed).toBe(true);
    expect(screen.queryByText("Right inspector panel")).not.toBeInTheDocument();
    expect(screen.getByText("Collapsed inspector rail")).toBeInTheDocument();
    expect(grid.style.gridTemplateColumns).toBe("minmax(0,1fr) 6px 44px");

    // Expanding from the rail restores the full panel and saved width.
    fireEvent.click(screen.getByText("Collapsed inspector rail"));
    expect(useUi.getState().rightPanelCollapsed).toBe(false);
    expect(screen.getByText("Right inspector panel")).toBeInTheDocument();
    expect(grid.style.gridTemplateColumns).toBe("minmax(0,1fr) 6px clamp(280px, 34vw, 440px)");
  });
});
