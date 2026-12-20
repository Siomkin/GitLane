import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRepo } from "@/store/repo";
import { useUi, MenuKind } from "@/store/ui";
import { useNotifications } from "@/store/notifications";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { ForgeKind } from "@/lib/api";
import { BranchContextMenu } from "./menus";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const realCheckoutBranch = useRepo.getState().checkoutBranch;
const realCheckoutRemoteBranch = useRepo.getState().checkoutRemoteBranch;
const realCheckoutDetached = useRepo.getState().checkoutDetached;

const localBranch = (name: string) => ({
  name,
  kind: "local" as const,
  target: "abc1234",
  isHead: false,
  upstream: null,
  remote: null,
});

const remoteBranch = (name: string, remote: string | null = "origin") => ({
  name,
  kind: "remote" as const,
  target: "def5678",
  isHead: false,
  upstream: null,
  remote,
});

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "can_fast_forward") return Promise.resolve(false);
    return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
  });
  useRepo.setState({
    changes: { staged: [], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
    summary: {
      path: "/work/repo",
      workdir: "/work/repo",
      headBranch: "main",
      headOid: "1111111",
      detached: false,
      unborn: false,
      isWorktree: false,
    },
    forge: null,
    branches: [],
    worktrees: [],
    selectedCommits: [],
    checkoutBranch: realCheckoutBranch,
    checkoutRemoteBranch: realCheckoutRemoteBranch,
    checkoutDetached: realCheckoutDetached,
  });
  useUi.setState({
    menu: null,
    confirm: null,
    deleteBranch: null,
    prompt: null,
    deleteWorktree: null,
    createBranchOpen: false,
    createBranchStart: null,
    aiActions: null,
  });
  useNotifications.setState({ toasts: [] });
});

describe("BranchContextMenu remote checkout actions", () => {
  it("offers both local and detached checkout for a configured remote-only branch", async () => {
    const checkoutBranch = vi.fn().mockResolvedValue("Checked out");
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out release");
    const checkoutDetached = vi.fn().mockResolvedValue("Checked out origin/release (detached)");
    useRepo.setState({
      branches: [remoteBranch("origin/release", "origin")],
      checkoutBranch,
      checkoutRemoteBranch,
      checkoutDetached,
    });
    useUi.setState({
      menu: { kind: MenuKind.Context, state: { x: 10, y: 10, branch: "origin/release", isCurrent: false } },
    });
    render(<BranchContextMenu />);

    expect(screen.getByRole("menuitem", { name: "Checkout release" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Checkout origin/release detached" }));

    await waitFor(() =>
      expect(checkoutDetached).toHaveBeenCalledWith("refs/remotes/origin/release", {
        ref: "origin/release",
        kind: "remote",
        label: "origin/release",
      }),
    );
    expect(checkoutBranch).not.toHaveBeenCalled();
    expect(checkoutRemoteBranch).not.toHaveBeenCalled();
  });

  it("checks out an unconfigured git-svn remote ref as a local branch while keeping remote delete and forge links hidden", async () => {
    const checkoutBranch = vi.fn().mockResolvedValue("Checked out");
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out release");
    const checkoutDetached = vi.fn().mockResolvedValue("Checked out origin/release (detached)");
    useRepo.setState({
      forge: {
        hasRemote: true,
        kind: ForgeKind.GitHub,
        forge: "GitHub",
        host: "github.com",
        webUrl: "https://github.com/org/project",
      },
      branches: [remoteBranch("origin/release", null)],
      checkoutBranch,
      checkoutRemoteBranch,
      checkoutDetached,
    });
    useUi.setState({
      menu: { kind: MenuKind.Context, state: { x: 10, y: 10, branch: "origin/release", isCurrent: false } },
    });
    render(<BranchContextMenu />);

    expect(screen.getByRole("menuitem", { name: "Checkout origin/release detached" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /View on GitHub/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Danger zone" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: "Checkout release" }));

    await waitFor(() => expect(checkoutRemoteBranch).toHaveBeenCalledWith("origin", "release"));
    expect(checkoutBranch).not.toHaveBeenCalled();
    expect(checkoutDetached).not.toHaveBeenCalled();
  });

  it("supports single-segment unconfigured remote refs with an empty remote prefix", async () => {
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out git-svn");
    const checkoutDetached = vi.fn().mockResolvedValue("Checked out git-svn (detached)");
    useRepo.setState({
      branches: [remoteBranch("git-svn", null)],
      checkoutRemoteBranch,
      checkoutDetached,
    });
    useUi.setState({
      menu: { kind: MenuKind.Context, state: { x: 10, y: 10, branch: "git-svn", isCurrent: false } },
    });
    render(<BranchContextMenu />);

    expect(screen.getByRole("menuitem", { name: "Checkout git-svn detached" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Checkout git-svn" }));

    await waitFor(() => expect(checkoutRemoteBranch).toHaveBeenCalledWith("", "git-svn"));
    expect(checkoutDetached).not.toHaveBeenCalled();
  });

  it("offers local and detached checkout when a same-named local branch already exists", async () => {
    const checkoutBranch = vi.fn().mockResolvedValue("Checked out");
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out release");
    const checkoutDetached = vi.fn().mockResolvedValue("Checked out origin/release (detached)");
    useRepo.setState({
      branches: [localBranch("release"), remoteBranch("origin/release", null)],
      checkoutBranch,
      checkoutRemoteBranch,
      checkoutDetached,
    });
    useUi.setState({
      menu: { kind: MenuKind.Context, state: { x: 10, y: 10, branch: "origin/release", isCurrent: false } },
    });
    render(<BranchContextMenu />);

    expect(screen.getByRole("menuitem", { name: "Checkout release" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Checkout origin/release detached" }));

    await waitFor(() =>
      expect(checkoutDetached).toHaveBeenCalledWith("refs/remotes/origin/release", {
        ref: "origin/release",
        kind: "remote",
        label: "origin/release",
      }),
    );
    expect(checkoutBranch).not.toHaveBeenCalled();
    expect(checkoutRemoteBranch).not.toHaveBeenCalled();
  });

  it("falls back to checkoutDetached instead of checkoutBranch when a remote ref has no candidate", async () => {
    const checkoutBranch = vi.fn().mockResolvedValue("Checked out");
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out");
    const checkoutDetached = vi.fn().mockResolvedValue("Checked out origin/ (detached)");
    useRepo.setState({
      branches: [remoteBranch("origin/", null)],
      checkoutBranch,
      checkoutRemoteBranch,
      checkoutDetached,
    });
    useUi.setState({
      menu: { kind: MenuKind.Context, state: { x: 10, y: 10, branch: "origin/", isCurrent: false } },
    });
    render(<BranchContextMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: "Checkout origin/ (detached)" }));

    await waitFor(() =>
      expect(checkoutDetached).toHaveBeenCalledWith("refs/remotes/origin/", {
        ref: "origin/",
        kind: "remote",
        label: "origin/",
      }),
    );
    expect(checkoutBranch).not.toHaveBeenCalled();
    expect(checkoutRemoteBranch).not.toHaveBeenCalled();
  });

  it("does not offer remote checkout actions when local and remote branches share the exact same name", async () => {
    const checkoutBranch = vi.fn().mockResolvedValue("Checked out origin/release");
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out release");
    const checkoutDetached = vi.fn().mockResolvedValue("Checked out detached");
    useRepo.setState({
      branches: [localBranch("origin/release"), remoteBranch("origin/release", null)],
      checkoutBranch,
      checkoutRemoteBranch,
      checkoutDetached,
    });
    useUi.setState({
      menu: { kind: MenuKind.Context, state: { x: 10, y: 10, branch: "origin/release", isCurrent: false } },
    });
    render(<BranchContextMenu />);

    expect(screen.queryByRole("menuitem", { name: "Checkout release" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Checkout origin/release detached" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Checkout origin/release" }));

    await waitFor(() => expect(checkoutBranch).toHaveBeenCalledWith("origin/release"));
    expect(checkoutRemoteBranch).not.toHaveBeenCalled();
    expect(checkoutDetached).not.toHaveBeenCalled();
  });
});
