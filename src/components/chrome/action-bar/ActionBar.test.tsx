import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
// A PR list load also fetches the repo's stacks for the row badges, and a detail
// load fetches its own stack. Neither is what these tests assert on, and both
// would otherwise land in `invokeMock` — breaking `toHaveBeenLastCalledWith`
// (the badge read would be the last call) and the positional counts. Answer them
// outside the mock so it only sees the commands under test.
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args?: unknown) => {
    if (command === "repository_stacks") return Promise.resolve([]);
    if (command === "pull_request_stack") return Promise.resolve(null);
    return invokeMock(command, args);
  },
}));

import { ForgeKind, type BranchInfo, type ForgeAuthStatus, type RepoForge, type RepoSummary } from "@/lib/api";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { useRepo } from "@/store/repo";
import { useRemoteSessions } from "@/store/remoteSessions";
import { usePulls } from "@/store/pulls";
import { useAccounts } from "@/store/accounts";
import { providerTokenKey } from "@/store/accountsStorage";
import { useUi, MenuKind } from "@/store/ui";
import { isMac } from "@/lib/platform";
import { ActionBar } from "./ActionBar";
import { BranchNavigatorOverlay } from "@/components/navigation/branch-navigator/BranchNavigatorOverlay";
import { HandoffDialog } from "@/components/chrome/overlays/handoff/HandoffDialog";
import { capabilitiesFor } from "@/test/forgeFixtures";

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

// True when `a` precedes `b` in document order.
const precedes = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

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
  });
  useUi.setState({
    prompt: null,
    confirm: null,
    navOpen: false,
    navPinned: false,
    navFocusSeq: 0,
    leftTab: "history",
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

describe("ActionBar layout order", () => {
  it("stacks anchored popovers above the workspace", () => {
    const { container } = render(<ActionBar />);

    expect(container.firstElementChild).toHaveClass("relative", "z-40");
  });

  it("places the provider indicator in the right cluster, just before Fetch (after the branch trigger)", () => {
    render(<ActionBar />);

    const commitsTab = screen.getByRole("button", { name: /Commits/ });
    const prsTab = screen.getByRole("button", { name: /PRs/ });
    const branchTrigger = screen.getByTitle(/Branches, worktrees & stashes/);
    const provider = screen.getByRole("button", { name: /remote provider/i });
    const fetchBtn = screen.getByTitle("Fetch");

    // Segmented control (Commits | PRs) → branch trigger → provider indicator → Fetch.
    expect(precedes(commitsTab, prsTab)).toBe(true);
    expect(precedes(prsTab, branchTrigger)).toBe(true);
    expect(branchTrigger).toHaveAttribute("data-nav-trigger");
    expect(precedes(branchTrigger, provider)).toBe(true);
    expect(precedes(provider, fetchBtn)).toBe(true);
  });

  it("drives the ui store's view tab from the segmented control", () => {
    render(<ActionBar />);
    fireEvent.click(screen.getByRole("button", { name: /PRs/ }));
    expect(useUi.getState().leftTab).toBe("pulls");
    fireEvent.click(screen.getByRole("button", { name: /Commits/ }));
    expect(useUi.getState().leftTab).toBe("history");
  });

  it("keeps PRs and the server's Terminal on for a repository opened over SSH, and says only what is off", () => {
    useRepo.setState({
      summary: { ...SUMMARY, path: "ssh://devbox/srv/app", workdir: "ssh://devbox/srv/app/" },
      forge: null,
    });
    render(<ActionBar />);

    const prs = screen.getByRole("button", { name: /PRs/ });
    expect(prs).toBeEnabled();
    const terminal = screen.getByRole("button", { name: /Terminal/ });
    expect(terminal).toBeEnabled();
    expect(terminal).not.toHaveAttribute("title", "Unavailable for remote repositories");
    fireEvent.click(prs);
    expect(useUi.getState().leftTab).toBe("pulls");

    const host = screen.getByRole("status");
    expect(host).toHaveTextContent("SSHdevbox");
    const tooltip = host.getAttribute("title") ?? "";
    expect(tooltip).toMatch(/server's own credentials/);
    expect(tooltip).toMatch(/File editing, opening files on this computer and agents are off/);
    expect(tooltip).not.toMatch(/terminal/i);
    expect(tooltip).not.toMatch(/pull requests/i);

    // A disconnected tab has no summary, so no terminal either.
    act(() => useRepo.setState({ summary: null }));
    expect(screen.getByRole("button", { name: /Terminal/ })).toBeDisabled();
  });

  it("disables PRs over SSH for a Bitbucket remote, naming the provider", () => {
    useRepo.setState({
      summary: { ...SUMMARY, path: "ssh://devbox/srv/app", workdir: "ssh://devbox/srv/app/" },
      forge: {
        hasRemote: true,
        kind: ForgeKind.Bitbucket,
        forge: "Bitbucket",
        host: "bitbucket.org",
        webUrl: "https://bitbucket.org/o/r",
        capabilities: null,
      },
    });
    render(<ActionBar />);
    const prs = screen.getByRole("button", { name: /PRs/ });
    expect(prs).toBeDisabled();
    expect(prs).toHaveAttribute("title", "Bitbucket pull requests are unavailable for remote repositories");
  });

  it("links a remote repository to its hosting provider without the local account indicator", () => {
    useRepo.setState({
      summary: { ...SUMMARY, path: "ssh://devbox/srv/app", workdir: "ssh://devbox/srv/app/" },
      forge: {
        hasRemote: true,
        kind: ForgeKind.GitHub,
        forge: "GitHub",
        host: "github.com",
        webUrl: "https://github.com/o/r",
        capabilities: null,
      },
    });
    render(<ActionBar />);
    expect(screen.getByRole("button", { name: /GitHub/ })).toHaveAttribute("title", "Open on GitHub");
    expect(screen.queryByRole("button", { name: /remote provider/i })).toBeNull();
  });

  it("shows which login the server's gh acts as for a remote repository", () => {
    useRemoteSessions.setState({
      serverLogins: {
        "ssh://devbox/srv/app": {
          provider: "gh",
          host: "github.com",
          installed: true,
          supported: true,
          requiredVersion: null,
          login: "octocat",
        },
      },
    });
    useRepo.setState({
      summary: { ...SUMMARY, path: "ssh://devbox/srv/app", workdir: "ssh://devbox/srv/app/" },
      forge: {
        hasRemote: true,
        kind: ForgeKind.GitHub,
        forge: "GitHub",
        host: "github.com",
        webUrl: "https://github.com/o/r",
        capabilities: null,
      },
    });
    render(<ActionBar />);
    const link = screen.getByRole("button", { name: /GitHub/ });
    expect(link).toHaveTextContent("GitHubas octocat");
    expect(link).toHaveAttribute("title", "Open on GitHub · devbox is signed in as octocat");
    // The held answer is reused: the server is asked once per connect.
    expect(invokeMock).not.toHaveBeenCalledWith("remote_invoke", expect.objectContaining({ command: "forge_server_login" }));
    useRemoteSessions.setState({ serverLogins: {} });
  });

  it("puts the server's sign-in command on the SSH chip, opening its terminal", () => {
    useRemoteSessions.setState({
      serverLogins: {
        "ssh://devbox/srv/app": {
          provider: "gh",
          host: "github.com",
          installed: true,
          supported: true,
          requiredVersion: null,
          login: null,
        },
      },
    });
    useUi.setState({ terminalView: "hidden" });
    useRepo.setState({
      summary: { ...SUMMARY, path: "ssh://devbox/srv/app", workdir: "ssh://devbox/srv/app/" },
      forge: {
        hasRemote: true,
        kind: ForgeKind.GitHub,
        forge: "GitHub",
        host: "github.com",
        webUrl: "https://github.com/o/r",
        capabilities: null,
      },
    });
    render(<ActionBar />);
    const signIn = screen.getByRole("button", { name: "Sign in" });
    expect(signIn).toHaveAttribute(
      "title",
      "devbox is not signed in to GitHub. Run `gh auth login --hostname github.com` in the terminal on devbox.",
    );
    fireEvent.click(signIn);
    expect(useUi.getState().terminalView).toBe("open");
    useRemoteSessions.setState({ serverLogins: {} });
  });

  it("enables the toolbar Stash action for untracked-only changes", () => {
    const stash = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({
      stash,
      loading: false,
      changes: {
        staged: [],
        unstaged: [{ path: "new.txt", status: "U", add: 1, del: 0, binary: false }],
        conflicted: [],
        advanced: emptyAdvancedState,
      },
    });

    render(<ActionBar />);
    const button = screen.getByTitle("Stash");
    expect(button).toBeEnabled();

    fireEvent.click(button);
    expect(stash).toHaveBeenCalledOnce();
  });

  it("renders no provider indicator when the repo's forge is unknown", () => {
    useRepo.setState({ forge: null });
    render(<ActionBar />);
    expect(screen.queryByRole("button", { name: /remote provider/i })).toBeNull();
  });

  it("still shows the provider indicator for a remote-less repo (the 'missing' state)", () => {
    useRepo.setState({ forge: { hasRemote: false, kind: null, forge: null, host: null, webUrl: null } });
    render(<ActionBar />);
    expect(screen.getByRole("button", { name: /remote provider/i })).toBeInTheDocument();
  });

  it("quietly loads GitHub PRs for the toolbar badge before PRs mode opens", () => {
    render(<ActionBar />);
    expect(invokeMock).toHaveBeenCalledWith("list_pull_requests", {
      path: SUMMARY.path,
      account: null,
    });
  });

  it("quietly loads GitLab MRs for the toolbar badge before PRs mode opens", () => {
    // GitLab merge requests light up the same PR surface (GL-140); with no glab
    // or keychain token in the test env the account resolves to null (glab path).
    useRepo.setState({
      forge: { ...FORGE, kind: ForgeKind.GitLab, capabilities: capabilitiesFor(ForgeKind.GitLab), forge: "GitLab", host: "gitlab.com" },
    });
    render(<ActionBar />);
    expect(invokeMock).toHaveBeenCalledWith("list_pull_requests", {
      path: SUMMARY.path,
      account: null,
    });
  });

  it("does not prefetch PRs for unsupported remotes", () => {
    useRepo.setState({
      forge: { ...FORGE, kind: ForgeKind.AzureDevOps, capabilities: capabilitiesFor(ForgeKind.AzureDevOps), forge: "Azure DevOps", host: "dev.azure.com" },
    });
    render(<ActionBar />);
    expect(invokeMock).not.toHaveBeenCalledWith("list_pull_requests", expect.anything());
  });

  it("prefetches PRs for a Bitbucket remote (GL-141)", () => {
    useRepo.setState({
      forge: { ...FORGE, kind: ForgeKind.Bitbucket, capabilities: capabilitiesFor(ForgeKind.Bitbucket), forge: "Bitbucket", host: "bitbucket.org" },
    });
    render(<ActionBar />);
    expect(invokeMock).toHaveBeenCalledWith("list_pull_requests", { path: SUMMARY.path, account: null });
  });

  it("does not treat a bare HTTPS Bitbucket remote as configured transport auth", () => {
    useRepo.setState({
      forge: {
        ...FORGE,
        kind: ForgeKind.Bitbucket,
        capabilities: capabilitiesFor(ForgeKind.Bitbucket),
        forge: "Bitbucket",
        host: "bitbucket.org",
        webUrl: "https://bitbucket.org/darang/gitlanebucket",
      },
      remotes: [
        {
          name: "origin",
          fetchUrl: "https://bitbucket.org/darang/gitlanebucket.git",
          pushUrl: "https://bitbucket.org/darang/gitlanebucket.git",
          isDefault: true,
        },
      ],
    });

    render(<ActionBar />);

    expect(
      screen.getByRole("button", {
        name: /bitbucket\.org\/darang\/gitlanebucket · set up auth for pull requests/i,
      }),
    ).toBeInTheDocument();
  });

  it("treats an HTTPS Bitbucket username as configured transport auth", () => {
    useRepo.setState({
      forge: {
        ...FORGE,
        kind: ForgeKind.Bitbucket,
        capabilities: capabilitiesFor(ForgeKind.Bitbucket),
        forge: "Bitbucket",
        host: "bitbucket.org",
        webUrl: "https://bitbucket.org/darang/gitlanebucket",
      },
      remotes: [
        {
          name: "origin",
          fetchUrl: "https://alice@bitbucket.org/darang/gitlanebucket.git",
          pushUrl: "https://alice@bitbucket.org/darang/gitlanebucket.git",
          isDefault: true,
        },
      ],
    });

    render(<ActionBar />);

    expect(
      screen.getByRole("button", {
        name: /bitbucket\.org\/darang\/gitlanebucket · git auth configured, pull requests unavailable/i,
      }),
    ).toBeInTheDocument();
  });

  it("keeps Pull enabled when the current branch has an upstream", () => {
    useRepo.setState({
      branches: [branch({ sync: { status: "behind", upstream: "origin/main", ahead: 0, behind: 2 } })],
    });

    render(<ActionBar />);

    expect(screen.getByTitle("2 commits behind origin/main.")).toBeEnabled();
    expect(screen.getByTitle(/Push unavailable/)).toBeDisabled();
    expect(screen.getByText("↓2")).toBeInTheDocument();
  });

  it("enables Push when the current branch is ahead of its upstream", () => {
    useRepo.setState({
      branches: [branch({ sync: { status: "ahead", upstream: "origin/main", ahead: 1, behind: 0 } })],
    });

    render(<ActionBar />);

    expect(
      screen.getAllByTitle("1 commit ahead of origin/main.").every((button) => !button.hasAttribute("disabled")),
    ).toBe(true);
    expect(screen.getByText("↑1")).toBeInTheDocument();
  });

  it("disables Push for a diverged branch and offers Force push with lease", async () => {
    const preview = {
      summary: "Force-push main with lease",
      details: ["Pushes main to origin at refs/heads/main."],
      warnings: ["The destination must still match the preview."],
      expectedOid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      remote: "origin",
      destinationRef: "refs/heads/main",
      destinationOid: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      pushEndpointToken: "endpoint-token",
    };
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "preview_force_push") return Promise.resolve(preview);
      if (cmd === "repository_stacks") return Promise.resolve([]);
      if (cmd === "pull_request_stack") return Promise.resolve(null);
      return Promise.resolve([]);
    });
    const forcePush = vi.fn().mockResolvedValue("Force-pushed main (with lease)");
    useRepo.setState({
      branches: [branch({ sync: { status: "diverged", upstream: "origin/main", ahead: 2, behind: 3 } })],
      forcePush,
    });

    render(<ActionBar />);

    expect(screen.getByTitle(/Pull unavailable/)).toBeDisabled();
    expect(screen.getByTitle(/^Push unavailable/)).toBeDisabled();
    expect(screen.getByText("↑2 ↓3")).toBeInTheDocument();
    const force = screen.getByTitle(/Force-push main with lease/);
    expect(force).toBeEnabled();

    fireEvent.click(force);
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("preview_force_push", {
      path: "/repo",
      branch: "main",
    }));
    await waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    useUi.getState().confirm!.onConfirm();
    await waitFor(() => expect(forcePush).toHaveBeenCalledWith("main", preview));
  });

  it("keeps Pull available for an up-to-date remote-tracking ref because git pull fetches first", () => {
    render(<ActionBar />);
    expect(screen.getByTitle("Up to date with origin/main.")).toBeEnabled();
    expect(screen.getByTitle(/Push unavailable/)).toBeDisabled();
    expect(screen.queryByText("synced")).not.toBeInTheDocument();
  });

  it("opens the publish prompt when pushing a branch without an upstream", () => {
    const publishBranch = vi.fn().mockResolvedValue("published");
    useRepo.setState({
      publishBranch,
      branches: [
        branch({
          upstream: null,
          sync: { status: "noUpstream", upstream: null, ahead: 0, behind: 0 },
        }),
      ],
    });

    render(<ActionBar />);
    fireEvent.click(screen.getByTitle("This branch has no upstream configured."));

    const prompt = useUi.getState().prompt;
    expect(prompt).not.toBeNull();
    expect(prompt?.title).toBe("Publish main");
    expect(prompt?.defaultValue).toBe("origin/main");
    prompt!.onSubmit("origin/main");
    expect(publishBranch).toHaveBeenCalledWith("main", "origin/main", "origin");
  });

  it("shows a failed publish as an error toast instead of dropping it", async () => {
    const failure = { kind: "auth", code: "credentialsMissing", message: "fatal: could not read Username" };
    const publishBranch = vi.fn().mockRejectedValue(failure);
    const showToast = vi.fn();
    const realShowToast = useUi.getState().showToast;
    useUi.setState({ showToast });
    useRepo.setState({
      publishBranch,
      branches: [
        branch({
          upstream: null,
          sync: { status: "noUpstream", upstream: null, ahead: 0, behind: 0 },
        }),
      ],
    });
    try {
      render(<ActionBar />);
      fireEvent.click(screen.getByTitle("This branch has no upstream configured."));
      useUi.getState().prompt!.onSubmit("origin/main");
      await waitFor(() => expect(showToast).toHaveBeenCalledWith(failure, "error"));
    } finally {
      useUi.setState({ showToast: realShowToast });
    }
  });

  it("pre-fills a fresh publish target for a stale upstream, not the pruned ref", () => {
    const publishBranch = vi.fn().mockResolvedValue("published");
    useRepo.setState({
      publishBranch,
      branches: [
        branch({
          upstream: "origin/deleted",
          sync: { status: "staleUpstream", upstream: "origin/deleted", ahead: 0, behind: 0 },
        }),
      ],
    });

    render(<ActionBar />);
    fireEvent.click(screen.getByText("Push"));

    const prompt = useUi.getState().prompt;
    expect(prompt?.title).toBe("Publish main");
    expect(prompt?.defaultValue).toBe("origin/main");
    prompt!.onSubmit("origin/main");
    expect(publishBranch).toHaveBeenCalledWith("main", "origin/main", "origin");
  });

  it("opens the publish prompt when up to date with a differently-named upstream", () => {
    const publishBranch = vi.fn().mockResolvedValue("published");
    useRepo.setState({
      summary: { ...SUMMARY, headBranch: "infra/deploy-bootstrap-seed" },
      publishBranch,
      branches: [
        branch({
          name: "infra/deploy-bootstrap-seed",
          upstream: "origin/develop",
          upstreamRemote: "origin",
          sync: { status: "upToDate", upstream: "origin/develop", ahead: 0, behind: 0 },
        }),
        {
          name: "origin/develop",
          kind: "remote",
          target: "abc1234",
          isHead: false,
          upstream: null,
          remote: "origin",
        },
      ],
    });

    render(<ActionBar />);
    fireEvent.click(screen.getByText("Push"));

    const prompt = useUi.getState().prompt;
    expect(prompt?.title).toBe("Publish infra/deploy-bootstrap-seed");
    expect(prompt?.defaultValue).toBe("origin/infra/deploy-bootstrap-seed");
    prompt!.onSubmit("origin/infra/deploy-bootstrap-seed");
    expect(publishBranch).toHaveBeenCalledWith(
      "infra/deploy-bootstrap-seed",
      "origin/infra/deploy-bootstrap-seed",
      "origin",
    );
  });

  it("does not permanently disable Pull and Push when branch sync state is unavailable", () => {
    useRepo.setState({ branches: [] });

    render(<ActionBar />);

    const fallbackTitle = "Sync state is unavailable. Pull or push will let git validate the operation.";
    expect(screen.getAllByTitle(fallbackTitle).every((button) => !button.hasAttribute("disabled"))).toBe(true);
    expect(screen.queryByTitle(/Pull unavailable/)).not.toBeInTheDocument();
    expect(screen.queryByTitle(/Push unavailable/)).not.toBeInTheDocument();
  });

  it("keeps detached HEAD Pull and Push disabled with explicit copy", () => {
    useRepo.setState({
      summary: { ...SUMMARY, headBranch: null, detached: true },
      branches: [],
    });

    render(<ActionBar />);

    expect(screen.getByText(/detached @/)).toBeInTheDocument();
    expect(screen.getByTitle(/Pull unavailable. Detached HEAD/)).toBeDisabled();
    expect(screen.getByTitle(/Push unavailable. Detached HEAD/)).toBeDisabled();
  });

  it("labels an unborn repo 'No commits yet' even though the branch name resolves", () => {
    // Fresh `git init`: the backend now resolves the branch name from HEAD's
    // symbolic target (GL-115 follow-up), so headBranch is populated *and*
    // unborn is true. The unborn guard must still win so the toolbar shows
    // "No commits yet" rather than the bare branch name.
    useRepo.setState({
      summary: { ...SUMMARY, headBranch: "master", unborn: true },
      branches: [],
    });

    render(<ActionBar />);

    expect(screen.getByText("No commits yet")).toBeInTheDocument();
    expect(screen.queryByText("master")).not.toBeInTheDocument();
    expect(screen.queryByText("No branch")).not.toBeInTheDocument();
    // Pull/Push stay disabled — there is nothing to sync yet.
    expect(screen.getByTitle(/Pull unavailable.*no commits yet/i)).toBeDisabled();
    expect(screen.getByTitle(/Push unavailable.*no commits yet/i)).toBeDisabled();
  });
});

describe("ActionBar PR badge polling (GL-182)", () => {
  const prLoads = () =>
    invokeMock.mock.calls.filter((c) => c[0] === "list_pull_requests").length;

  it("refreshes the badge on the interval and stops on unmount", async () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<ActionBar />);
      expect(prLoads()).toBe(1); // warm the badge immediately

      await vi.advanceTimersByTimeAsync(60_000);
      expect(prLoads()).toBe(2);

      unmount();
      await vi.advanceTimersByTimeAsync(180_000);
      expect(prLoads()).toBe(2); // interval cleaned up — no orphan polling
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips the quiet refresh while the window is hidden", async () => {
    vi.useFakeTimers();
    try {
      render(<ActionBar />);
      expect(prLoads()).toBe(1);

      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      await vi.advanceTimersByTimeAsync(120_000);
      expect(prLoads()).toBe(1); // background window — no wasted gh calls

      Object.defineProperty(document, "hidden", { value: false, configurable: true });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(prLoads()).toBe(2);
    } finally {
      vi.useRealTimers();
      Object.defineProperty(document, "hidden", { value: false, configurable: true });
    }
  });

  it("re-arms and refetches immediately when the repo path changes", async () => {
    render(<ActionBar />);
    expect(invokeMock).toHaveBeenCalledWith("list_pull_requests", {
      path: "/repo",
      account: null,
    });

    await act(async () => {
      useRepo.setState({ summary: { ...SUMMARY, path: "/repo2", workdir: "/repo2" } });
    });

    expect(invokeMock).toHaveBeenCalledWith("list_pull_requests", {
      path: "/repo2",
      account: null,
    });
  });

  it("re-arms and refetches immediately, as the new account, when the bound PR account changes", async () => {
    render(<ActionBar />);
    expect(prLoads()).toBe(1);

    const ref = { provider: "gh", host: "github.com", accountId: "gh:alice", login: "alice" } as const;
    await act(async () => {
      useAccounts.setState({ repoAccountRef: ref });
    });

    expect(prLoads()).toBe(2);
    // The refetch must carry the NEW account, not just fire again.
    expect(invokeMock).toHaveBeenLastCalledWith("list_pull_requests", {
      path: "/repo",
      account: ref,
    });
  });

  it("re-arms when the forge switches between PR-capable kinds", async () => {
    render(<ActionBar />);
    expect(prLoads()).toBe(1);
    await act(async () => {}); // settle the initial load so the next isn't queue-merged

    await act(async () => {
      useRepo.setState({
        forge: { ...FORGE, kind: ForgeKind.GitLab, capabilities: capabilitiesFor(ForgeKind.GitLab), forge: "GitLab", host: "gitlab.com" },
      });
    });

    expect(prLoads()).toBe(2); // immediate warm reload for the new forge
  });

  it("stops polling when the forge switches to an unsupported kind mid-session", async () => {
    vi.useFakeTimers();
    try {
      render(<ActionBar />);
      expect(prLoads()).toBe(1);

      await act(async () => {
        useRepo.setState({
          forge: { ...FORGE, kind: ForgeKind.AzureDevOps, capabilities: capabilitiesFor(ForgeKind.AzureDevOps), forge: "Azure DevOps", host: "dev.azure.com" },
        });
      });
      await vi.advanceTimersByTimeAsync(180_000);
      expect(prLoads()).toBe(1); // old interval cleaned up, no new one armed
    } finally {
      vi.useRealTimers();
    }
  });

  // GL-184: for GitLab/Bitbucket the identity behind the quiet badge loads is
  // `prAccountRef()` (glab readiness / native keychain tokens), which changes
  // WITHOUT `repoAccountRef` changing. Saving or deleting a provider token must
  // re-arm polling immediately — not wait out the current 60s interval tick.
  it("re-arms and refetches immediately when a GitLab provider token is saved (GL-184)", async () => {
    useRepo.setState({
      forge: { ...FORGE, kind: ForgeKind.GitLab, capabilities: capabilitiesFor(ForgeKind.GitLab), forge: "GitLab", host: "gitlab.com" },
    });
    render(<ActionBar />);
    expect(prLoads()).toBe(1); // warm load, zero-config (no glab, no token → null account)
    await act(async () => {}); // settle the initial load so the next isn't queue-merged

    await act(async () => {
      useAccounts.setState({
        providerTokens: {
          [providerTokenKey("gitlab.com", "alice")]: {
            provider: "gitlab",
            credentialHost: "gitlab.com",
            accountId: "gitlab:alice",
            login: "alice",
            savedAt: 1,
          },
        },
      });
    });

    expect(prLoads()).toBe(2);
    // The refetch must authenticate as the freshly saved token, not just fire.
    expect(invokeMock).toHaveBeenLastCalledWith("list_pull_requests", {
      path: "/repo",
      account: { provider: "native", host: "gitlab.com", accountId: "gitlab:alice", login: "alice" },
    });
  });

  it("re-arms back to the zero-config account when the GitLab token is deleted (GL-184)", async () => {
    useRepo.setState({
      forge: { ...FORGE, kind: ForgeKind.GitLab, capabilities: capabilitiesFor(ForgeKind.GitLab), forge: "GitLab", host: "gitlab.com" },
    });
    useAccounts.setState({
      providerTokens: {
        [providerTokenKey("gitlab.com", "alice")]: {
          provider: "gitlab",
          credentialHost: "gitlab.com",
          accountId: "gitlab:alice",
          login: "alice",
          savedAt: 1,
        },
      },
    });
    render(<ActionBar />);
    expect(prLoads()).toBe(1);
    await act(async () => {});

    await act(async () => {
      useAccounts.setState({ providerTokens: {} });
    });

    expect(prLoads()).toBe(2);
    expect(invokeMock).toHaveBeenLastCalledWith("list_pull_requests", {
      path: "/repo",
      account: null,
    });
  });

  it("re-arms when glab readiness flips for a GitLab repo (GL-184)", async () => {
    // The glab zero-config path resolves to a null account both before AND
    // after glab authenticates — the request key alone can't see the flip, so
    // the polling identity must also carry gitlabReady.
    useRepo.setState({
      forge: { ...FORGE, kind: ForgeKind.GitLab, capabilities: capabilitiesFor(ForgeKind.GitLab), forge: "GitLab", host: "gitlab.com" },
    });
    render(<ActionBar />);
    expect(prLoads()).toBe(1);
    await act(async () => {});

    const glab: ForgeAuthStatus = {
      provider: "gitlab",
      forge: "GitLab",
      cli: "glab",
      authMethod: "cli",
      available: true,
      authenticated: true,
      loginCommand: "glab auth login",
      docsUrl: "",
      notes: "",
    };
    await act(async () => {
      useAccounts.setState({ forgeAuth: [glab] });
    });
    // glab became ready — refetch immediately (the account stays null; the
    // backend's transport changes underneath).
    expect(prLoads()).toBe(2);
    expect(invokeMock).toHaveBeenLastCalledWith("list_pull_requests", {
      path: "/repo",
      account: null,
    });

    await act(async () => {
      useAccounts.setState({ forgeAuth: [] });
    });
    expect(prLoads()).toBe(3); // glab signed out — re-arm again
  });

  it("re-arms with the OAuth transport identity when a Bitbucket token is saved (GL-184)", async () => {
    useRepo.setState({
      forge: { ...FORGE, kind: ForgeKind.Bitbucket, capabilities: capabilitiesFor(ForgeKind.Bitbucket), forge: "Bitbucket", host: "bitbucket.org" },
    });
    render(<ActionBar />);
    expect(prLoads()).toBe(1);
    await act(async () => {});

    await act(async () => {
      useAccounts.setState({
        providerTokens: {
          [providerTokenKey("bitbucket.org", "alice")]: {
            provider: "bitbucket",
            credentialHost: "bitbucket.org",
            accountId: "bb:alice",
            login: "alice",
            // OAuth tokens authenticate as the sentinel, not the handle (GL-139).
            transportUsername: "x-token-auth",
            savedAt: 1,
          },
        },
      });
    });

    expect(prLoads()).toBe(2);
    expect(invokeMock).toHaveBeenLastCalledWith("list_pull_requests", {
      path: "/repo",
      account: { provider: "native", host: "bitbucket.org", accountId: "bb:alice", login: "x-token-auth" },
    });
  });

  it("stops polling when the repo closes", async () => {
    vi.useFakeTimers();
    try {
      render(<ActionBar />);
      expect(prLoads()).toBe(1);

      await act(async () => {
        useRepo.setState({ summary: null });
      });
      await vi.advanceTimersByTimeAsync(120_000);
      expect(prLoads()).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ActionBar network ops — one at a time (GL-182)", () => {
  it("shows an automatic fetch on the Fetch button and blocks sibling network actions", () => {
    useRepo.setState({
      fetchingPath: SUMMARY.path,
      branches: [
        branch({
          sync: { status: "behind", upstream: "origin/main", ahead: 0, behind: 1 },
        }),
      ],
    });

    render(<ActionBar />);

    const fetchButton = screen.getByTitle("Fetch");
    expect(fetchButton.querySelector(".animate-spin")).not.toBeNull();
    expect(fetchButton).toBeEnabled();
    expect(screen.getByTitle("1 commit behind origin/main.")).toBeDisabled();
  });

  it("joins the displayed automatic fetch when the user clicks Fetch", async () => {
    const fetch = vi.fn().mockResolvedValue(true);
    useRepo.setState({ fetchingPath: SUMMARY.path, fetch });

    render(<ActionBar />);
    fireEvent.click(screen.getByTitle("Fetch"));

    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => {});
  });

  it("blocks all toolbar transports while another repository owns fetch", () => {
    useRepo.setState({ fetchingPath: "/other" });

    render(<ActionBar />);

    expect(screen.getByTitle("Fetch")).toBeDisabled();
    expect(screen.getByTitle("Up to date with origin/main.")).toBeDisabled();
    expect(screen.getByTitle(/Push unavailable/)).toBeDisabled();
  });

  it("ignores a second network op while the first is still in flight", async () => {
    let resolveFetch!: () => void;
    const fetch = vi.fn(
      () => new Promise<boolean>((res) => (resolveFetch = () => res(true))),
    );
    const pull = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({ fetch, pull });

    render(<ActionBar />);
    fireEvent.click(screen.getByTitle("Fetch"));
    expect(fetch).toHaveBeenCalledTimes(1);

    // A fast second click (same or another op) must not start while the first
    // promise is unresolved — busyRef guards synchronously, before state lands.
    fireEvent.click(screen.getByTitle("Fetch"));
    fireEvent.click(screen.getByTitle("Up to date with origin/main."));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(pull).not.toHaveBeenCalled();

    await act(async () => {
      resolveFetch();
    });
    fireEvent.click(screen.getByTitle("Up to date with origin/main."));
    expect(pull).toHaveBeenCalledTimes(1);
  });

  it("unlocks the guard when an op rejects, so the toolbar can never stay stuck", async () => {
    // Store actions surface their own failures and resolve; a rejection is a
    // contract violation — but even then the busy guard must release.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const fetch = vi.fn().mockRejectedValue(new Error("network down"));
      const pull = vi.fn().mockResolvedValue(undefined);
      useRepo.setState({ fetch, pull });

      render(<ActionBar />);
      fireEvent.click(screen.getByTitle("Fetch"));
      await act(async () => {});

      // The contract violation is logged, not swallowed silently.
      expect(warn).toHaveBeenCalledWith("fetch: network action rejected", expect.any(Error));

      fireEvent.click(screen.getByTitle("Up to date with origin/main."));
      expect(pull).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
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

  it("focuses the pinned sidebar search without opening the overlay in inspect mode", () => {
    useUi.setState({ navPinned: true, navOpen: false, navFocusSeq: 0, leftTab: "history" });
    render(<ActionBar />);

    const trigger = screen.getByTitle(/Focus branch sidebar search/);
    expect(trigger).toHaveAttribute("data-nav-trigger");

    fireEvent.click(trigger);
    expect(useUi.getState().navFocusSeq).toBe(1);
    expect(useUi.getState().navOpen).toBe(false);
  });

  it("still toggles the overlay when pinned in pulls or conflict mode", () => {
    useUi.setState({ navPinned: true, navOpen: false, navFocusSeq: 0, leftTab: "pulls" });
    const { rerender } = render(<ActionBar />);

    const pullsTrigger = screen.getByTitle(/Branches, worktrees & stashes/);
    fireEvent.click(pullsTrigger);
    expect(useUi.getState().navOpen).toBe(true);
    expect(useUi.getState().navFocusSeq).toBe(0);
    fireEvent.click(pullsTrigger);
    expect(useUi.getState().navOpen).toBe(false);

    act(() => {
      useUi.setState({ leftTab: "history" });
      useRepo.setState({
        operation: { kind: "merge", canSkip: false, files: [] },
      });
    });
    rerender(<ActionBar />);

    fireEvent.click(screen.getByTitle(/Branches, worktrees & stashes/));
    expect(useUi.getState().navOpen).toBe(true);
    expect(useUi.getState().navFocusSeq).toBe(0);
  });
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

describe("ActionBar worktree indicator", () => {
  const MAIN_WT = { name: "repo", path: "/repo", branch: "main", isMain: true, bare: false, prunable: false, locked: false };
  const LINKED_WT = { name: "repo-wt", path: "/work/repo-wt", branch: "feature", isMain: false, bare: false, prunable: false, locked: false };

  it("renders no worktree chip when the repo has only the main worktree", () => {
    useRepo.setState({ worktrees: [MAIN_WT] });
    render(<ActionBar />);
    expect(screen.queryByRole("button", { name: /worktree/i })).toBeNull();
  });

  it("renders no worktree chip when the main worktree is open, even though linked ones exist", () => {
    // Linked worktrees are discoverable in the navigator; no permanent toolbar badge.
    useRepo.setState({ worktrees: [MAIN_WT, LINKED_WT] });
    render(<ActionBar />);
    expect(screen.queryByRole("button", { name: /worktree/i })).toBeNull();
  });

  it("identifies the open repo as a linked worktree, exposes its path, and opens the navigator", () => {
    useRepo.setState({
      summary: { ...SUMMARY, path: "/work/repo-wt", workdir: "/work/repo-wt" },
      worktrees: [MAIN_WT, LINKED_WT],
    });
    render(<ActionBar />);

    // Icon-only chip: the worktree name is carried by the accessible label and
    // tooltip (the branch trigger to its left already shows the ref), not inline.
    const chip = screen.getByRole("button", { name: /Current worktree repo-wt/ });
    expect(chip).toHaveAttribute("title", expect.stringContaining("/work/repo-wt"));

    fireEvent.click(chip);
    expect(useUi.getState().navOpen).toBe(true);
  });

  it("switches straight back to the main checkout from the back button", () => {
    const openWorktree = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({
      summary: { ...SUMMARY, path: "/work/repo-wt", workdir: "/work/repo-wt" },
      worktrees: [MAIN_WT, LINKED_WT],
      openWorktree,
    });
    render(<ActionBar />);

    fireEvent.click(screen.getByRole("button", { name: "Back to main checkout" }));
    expect(openWorktree).toHaveBeenCalledWith("/repo");
  });

  it("guards leaving Changes when an inline diff edit is dirty", () => {
    useUi.setState({ leftTab: "changes", confirm: null });
    useRepo.setState({
      fileView: {
        surface: "diff",
        path: "a.ts",
        loading: false,
        error: null,
        content: { text: "before", size: 6, binary: false, truncated: false, expectedState: "s" },
        edit: { draft: "after", baseSize: 6, baseExpectedState: "s", saving: false, error: null },
      },
    });
    render(<ActionBar />);

    fireEvent.click(screen.getByRole("button", { name: /^Commits/ }));
    expect(useUi.getState().leftTab).toBe("changes");
    const confirm = useUi.getState().confirm;
    expect(confirm).toBeTruthy();
    act(() => confirm!.onConfirm());
    expect(useUi.getState().leftTab).toBe("history");
    expect(useRepo.getState().fileView).toBeNull();
  });
});
