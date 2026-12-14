import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args?: unknown) => {
    if (command === "repository_stacks") return Promise.resolve([]);
    if (command === "pull_request_stack") return Promise.resolve(null);
    return invokeMock(command, args);
  },
}));

import { ForgeKind, type BranchInfo, type RepoForge, type RepoSummary } from "@/lib/api";
import { isMac } from "@/lib/platform";
import { useAccounts } from "@/store/accounts";
import { usePulls } from "@/store/pulls";
import { useRepo } from "@/store/repo";
import { MenuKind, useUi } from "@/store/ui";
import { HandoffDialog } from "@/components/chrome/overlays/handoff/HandoffDialog";
import { BranchNavigatorOverlay } from "@/components/navigation/branch-navigator/BranchNavigatorOverlay";
import { capabilitiesFor } from "@/test/forgeFixtures";
import { YIELDED_NAV_VIEW_CASES } from "@/test/yieldedViewFixtures";
import { ActionBar } from "./ActionBar";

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
  capabilities: capabilitiesFor(ForgeKind.GitHub),
  forge: "GitHub",
  host: "github.com",
  webUrl: "https://github.com/o/r",
};

const branch = (over: Partial<BranchInfo> = {}): BranchInfo => ({
  name: "main",
  kind: "local",
  target: "abc1234",
  isHead: true,
  upstream: "origin/main",
  remote: null,
  sync: { status: "upToDate", upstream: "origin/main", ahead: 0, behind: 0 },
  ...over,
});

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue([]);
  useRepo.setState({
    summary: SUMMARY,
    forge: FORGE,
    branches: [branch()],
    worktrees: [],
    remotes: [],
    loading: false,
    fetchingPath: null,
    operation: null,
    compare: null,
    fileHistory: null,
    fileView: null,
    selectedFile: null,
  });
  useUi.setState({
    prompt: null,
    confirm: null,
    navOpen: false,
    navPinned: false,
    navFocusSeq: 0,
    leftTab: "history",
    changesAll: false,
    stackedReview: null,
    menu: null,
    createBranchOpen: false,
    deleteWorktree: null,
    handoff: null,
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

describe("ActionBar branch trigger & pinned sidebar", () => {
  it("toggles navOpen on click when unpinned and marks the button with data-nav-trigger", () => {
    render(<ActionBar />);
    const trigger = screen.getByTitle(/Branches, worktrees & stashes/);
    expect(trigger).toHaveAttribute("data-nav-trigger");

    fireEvent.click(trigger);
    expect(useUi.getState().navOpen).toBe(true);
    expect(useUi.getState().navFocusSeq).toBe(0);

    fireEvent.click(trigger);
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("focuses the pinned sidebar search without opening the overlay in history mode", () => {
    useUi.setState({ navPinned: true, navOpen: false, navFocusSeq: 0, leftTab: "history" });
    render(<ActionBar />);

    const trigger = screen.getByTitle(/Focus branch sidebar search/);
    expect(trigger).toHaveAttribute("data-nav-trigger");

    fireEvent.click(trigger);
    expect(useUi.getState().navFocusSeq).toBe(1);
    expect(useUi.getState().navOpen).toBe(false);
  });

  it.each(YIELDED_NAV_VIEW_CASES)(
    "toggles the floating overlay when pinned in yielded $name view",
    ({ setup }) => {
      useUi.setState({ navPinned: true, navOpen: false, navFocusSeq: 0 });
      setup();
      render(<ActionBar />);

      const trigger = screen.getByTitle(/Branches, worktrees & stashes/);
      fireEvent.click(trigger);
      expect(useUi.getState().navOpen).toBe(true);
      expect(useUi.getState().navFocusSeq).toBe(0);

      fireEvent.click(trigger);
      expect(useUi.getState().navOpen).toBe(false);
    },
  );
});

describe("ActionBar + BranchNavigatorOverlay dismissal", () => {
  const BarWithOverlay = () => (
    <>
      <ActionBar />
      <BranchNavigatorOverlay />
    </>
  );

  it("closes on outside mousedown, neighbouring toolbar press, and Escape, while staying open for inside presses", () => {
    useUi.setState({ navOpen: true });
    render(<BarWithOverlay />);

    fireEvent.mouseDown(screen.getByPlaceholderText("Search all refs"));
    expect(useUi.getState().navOpen).toBe(true);

    fireEvent.mouseDown(screen.getByTitle("Fetch"));
    expect(useUi.getState().navOpen).toBe(false);

    act(() => useUi.setState({ navOpen: true }));
    const outside = document.createElement("div");
    document.body.appendChild(outside);
    fireEvent.mouseDown(outside);
    expect(useUi.getState().navOpen).toBe(false);
    outside.remove();

    act(() => useUi.setState({ navOpen: true }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("keeps the trigger inside the dismiss exemption so mousedown + click toggles cleanly", () => {
    useUi.setState({ navOpen: true });
    render(<BarWithOverlay />);

    const trigger = screen.getByTitle(/Branches, worktrees & stashes/);
    fireEvent.mouseDown(trigger);
    expect(useUi.getState().navOpen).toBe(true);

    fireEvent.click(trigger);
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("suspends dismissal while a row menu or dialog is open, then resumes once cleared", () => {
    useUi.setState({
      navOpen: true,
      menu: { kind: MenuKind.Context, state: { x: 0, y: 0, branch: "feature", isCurrent: false } },
    });
    render(
      <>
        <BarWithOverlay />
        <HandoffDialog />
      </>,
    );

    const outside = document.createElement("div");
    document.body.appendChild(outside);
    fireEvent.mouseDown(outside);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(useUi.getState().navOpen).toBe(true);

    act(() => useUi.setState({ menu: null, confirm: { title: "Delete branch?", confirmLabel: "Delete", onConfirm: () => {} } }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(useUi.getState().navOpen).toBe(true);

    act(() => useUi.setState({ confirm: null, createBranchOpen: true }));
    fireEvent.mouseDown(outside);
    expect(useUi.getState().navOpen).toBe(true);

    act(() => useUi.setState({ createBranchOpen: false, deleteWorktree: { branch: "feat", worktreePath: "/repo-feat" } }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(useUi.getState().navOpen).toBe(true);

    act(() => useUi.setState({ deleteWorktree: null, handoff: { branch: "feat", sourcePath: "/repo-feat", sourceChanges: 0 } }));
    expect(screen.getByRole("dialog", { name: "Hand off feat" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(useUi.getState().handoff).toBeNull();
    expect(useUi.getState().navOpen).toBe(true);

    // Once blocking layers are gone, Escape closes the overlay again.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(useUi.getState().navOpen).toBe(false);
    outside.remove();
  });
});

describe("ActionBar navigator shortcut (GL-182)", () => {
  // ⌘⌥F on macOS, Ctrl+Alt+F on Windows/Linux — one binding, resolved per
  // platform by the registry (GL-346). `code: "KeyF"` because Option+F types ƒ.
  const primary = isMac ? { metaKey: true } : { ctrlKey: true };
  const other = isMac ? { ctrlKey: true } : { metaKey: true };

  it("opens the navigator on the platform's mod+Alt+F", () => {
    render(<ActionBar />);
    expect(useUi.getState().navOpen).toBe(false);

    fireEvent.keyDown(document, { ...primary, altKey: true, code: "KeyF" });
    expect(useUi.getState().navOpen).toBe(true);
  });

  it("ignores the other platform's modifier", () => {
    render(<ActionBar />);

    fireEvent.keyDown(document, { ...other, altKey: true, code: "KeyF" });
    expect(useUi.getState().navOpen).toBe(false);
  });
});
