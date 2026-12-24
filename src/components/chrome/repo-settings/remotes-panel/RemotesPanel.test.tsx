import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { ForgeKind, type RemoteInfo } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { useNotifications } from "@/store/notifications";
import { useAccounts, type Account, type StoredProviderToken } from "@/store/accounts";
import { RemotesPanel } from "./RemotesPanel";

const ORIGIN = {
  name: "origin",
  fetchUrl: "https://github.com/me/repo.git",
  pushUrl: "https://github.com/me/repo.git",
  isDefault: true,
};

const NEW_URL = "https://github.com/me/upstream.git";

// invoke router: list_remotes always resolves; add_remote is overridable per test.
const routeInvoke = (addResult: () => Promise<unknown>) =>
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "list_remotes") return Promise.resolve([ORIGIN]);
    if (cmd === "add_remote") return addResult();
    return Promise.resolve([]);
  });

const openAddForm = async () => {
  // The dashed "Add remote" trigger only renders once the list has loaded.
  fireEvent.click(await screen.findByRole("button", { name: "Add remote" }));
  fireEvent.change(screen.getByLabelText("Remote name"), { target: { value: "upstream" } });
  fireEvent.change(screen.getByLabelText("Remote URL"), { target: { value: NEW_URL } });
};

beforeEach(() => {
  invokeMock.mockReset();
  useRepo.setState({
    summary: { path: "/repo", workdir: "/repo/GitLane", headBranch: "main", headOid: "abc1234", detached: false, unborn: false, isWorktree: false },
    refresh: vi.fn().mockResolvedValue(undefined),
  });
  useAccounts.setState({ repoAccountRef: null });
  useUi.setState({ confirm: null, repoSettingsRemotesIntent: null });
  useNotifications.setState({ toasts: [] });
});

describe("RemotesPanel add UX", () => {
  it("keeps the form open with the user's input when the add fails", async () => {
    routeInvoke(() => Promise.reject("remote upstream already exists"));
    render(<RemotesPanel />);
    await openAddForm();

    fireEvent.click(screen.getByRole("button", { name: "Add remote" })); // submit
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "add_remote",
        expect.objectContaining({ name: "upstream", url: NEW_URL }),
      ),
    );

    // Form is still open and the URL the user typed is preserved.
    expect(screen.getByLabelText("Remote URL")).toHaveValue(NEW_URL);
    expect(useNotifications.getState().toasts.slice(-1)[0]?.title).toMatch(/Couldn't add upstream/);
  });

  it("collapses the form after a successful add", async () => {
    routeInvoke(() => Promise.resolve(""));
    render(<RemotesPanel />);
    await openAddForm();

    fireEvent.click(screen.getByRole("button", { name: "Add remote" })); // submit
    await waitFor(() => expect(screen.queryByLabelText("Remote URL")).toBeNull());
    // And the repo refresh fires so the toolbar provider updates immediately.
    expect(useRepo.getState().refresh).toHaveBeenCalled();
  });

  it("keeps the row in edit mode when a URL save fails", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "list_remotes") return Promise.resolve([ORIGIN]);
      if (cmd === "set_remote_url") return Promise.reject("fatal: bad URL");
      return Promise.resolve([]);
    });
    render(<RemotesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("URL for origin"), {
      target: { value: "https://github.com/me/changed.git" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_remote_url",
        expect.objectContaining({ name: "origin", url: "https://github.com/me/changed.git" }),
      ),
    );
    // Still editing — the URL field (and the user's edit) survive the failure.
    expect(screen.getByLabelText("URL for origin")).toHaveValue("https://github.com/me/changed.git");
  });

  it("blocks submit for an invalid remote name", async () => {
    routeInvoke(() => Promise.resolve(""));
    render(<RemotesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Add remote" }));
    fireEvent.change(screen.getByLabelText("Remote name"), { target: { value: "bad name" } });
    fireEvent.change(screen.getByLabelText("Remote URL"), { target: { value: NEW_URL } });

    expect(screen.getByRole("button", { name: "Add remote" })).toBeDisabled();
    expect(screen.getByText(/Remote name: letters or digits/)).toBeInTheDocument();
  });
});

describe("RemotesPanel — GitLab account label (GL-145)", () => {
  const GITLAB_ORIGIN: RemoteInfo = {
    name: "origin",
    fetchUrl: "https://gitlab.com/group/repo.git",
    pushUrl: "https://gitlab.com/group/repo.git",
    isDefault: true,
  };
  const gitlabToken: StoredProviderToken = {
    provider: "gitlab",
    credentialHost: "gitlab.com",
    accountId: "42",
    login: "ada",
    savedAt: 1,
  };
  // A stale legacy gh binding on the GitLab remote — must NOT win the label.
  const ghAccount = { id: "gh:github.com:1", login: "octocat", host: "github.com" } as unknown as Account;

  it("shows the glab/token account for a GitLab default remote, never a stale gh binding", async () => {
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "list_remotes" ? [GITLAB_ORIGIN] : []),
    );
    // gitlabPr() reads useRepo.remotes; RemotesPanel's own list drives the card.
    useRepo.setState({
      remotes: [GITLAB_ORIGIN],
      forge: { hasRemote: true, kind: ForgeKind.GitLab, forge: "GitLab", host: "gitlab.com", webUrl: "https://gitlab.com/group/repo" },
    });
    useAccounts.setState({
      loadForgeAuth: vi.fn(), // skip the on-mount probe + token reconcile
      accounts: [ghAccount],
      repoRemoteAccountIds: { origin: ghAccount.id },
      forgeAuth: [],
      providerTokens: { "gitlab.com\u0000ada": gitlabToken },
    });

    render(<RemotesPanel />);

    expect(await screen.findByText("Merge requests enabled")).toBeInTheDocument();
    expect(screen.getByText("@ada")).toBeInTheDocument();
    expect(screen.queryByText("@octocat")).toBeNull();
  });
});

describe("RemotesPanel — GitHub keychain token choice", () => {
  it("shows the token's login on the summary card once the default remote uses it", async () => {
    routeInvoke(() => Promise.resolve([]));
    useRepo.setState({
      remotes: [ORIGIN],
      forge: { hasRemote: true, kind: ForgeKind.GitHub, forge: "GitHub", host: "github.com", webUrl: "https://github.com/me/repo" },
    });
    const token: StoredProviderToken = {
      provider: "github",
      credentialHost: "github.com",
      accountId: "ada",
      login: "ada",
      savedAt: 1,
    };
    useAccounts.setState({
      loadForgeAuth: vi.fn(),
      accounts: [{ id: "gh:github.com:1", login: "octocat", host: "github.com", healthy: true } as unknown as Account],
      providerTokens: { "github.com\u0000ada": token },
      repoRemoteAccountIds: { origin: null },
    });

    render(<RemotesPanel />);

    expect(await screen.findByText("@ada")).toBeInTheDocument();
    expect(screen.queryByText("@octocat")).toBeNull();
  });
});

describe("RemotesPanel — Bitbucket account label (GL-141)", () => {
  const BITBUCKET_ORIGIN: RemoteInfo = {
    name: "origin",
    fetchUrl: "https://bitbucket.org/team/app.git",
    pushUrl: "https://bitbucket.org/team/app.git",
    isDefault: true,
  };
  const bitbucketToken: StoredProviderToken = {
    provider: "bitbucket",
    credentialHost: "bitbucket.org",
    accountId: "uuid-1",
    login: "ada",
    transportUsername: "x-token-auth",
    savedAt: 1,
  };
  // A stale legacy gh binding on the Bitbucket remote — must NOT win the label.
  const ghAccount = { id: "gh:github.com:1", login: "octocat", host: "github.com" } as unknown as Account;

  it("shows the Bitbucket token account for a Bitbucket default remote, never a stale gh binding", async () => {
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "list_remotes" ? [BITBUCKET_ORIGIN] : []),
    );
    // bitbucketPr() reads useRepo.remotes; RemotesPanel's own list drives the card.
    useRepo.setState({
      remotes: [BITBUCKET_ORIGIN],
      forge: { hasRemote: true, kind: ForgeKind.Bitbucket, forge: "Bitbucket", host: "bitbucket.org", webUrl: "https://bitbucket.org/team/app" },
    });
    useAccounts.setState({
      loadForgeAuth: vi.fn(), // skip the on-mount probe + token reconcile
      accounts: [ghAccount],
      repoRemoteAccountIds: { origin: ghAccount.id },
      forgeAuth: [],
      providerTokens: { "bitbucket.org ada": bitbucketToken },
    });

    render(<RemotesPanel />);

    expect(await screen.findByText("Pull requests enabled")).toBeInTheDocument();
    expect(screen.getByText("@ada")).toBeInTheDocument();
    expect(screen.queryByText("@octocat")).toBeNull();
  });
});

describe("RemotesPanel — connect an account from a remote", () => {
  it("hands off to Accounts on the remote's provider and records the way back", async () => {
    routeInvoke(() => Promise.resolve(""));
    // An account on another host: it doesn't match origin, but it is snapshotted.
    const ghes = { id: "gh:github.corp.example:2", login: "ada", host: "github.corp.example" } as unknown as Account;
    useAccounts.setState({ accounts: [ghes], providerTokens: {}, repoRemoteAccountIds: {} });
    useRepo.setState({ forge: null });
    useUi.setState({ repoSettingsOpen: true, settingsOpen: false, settingsReturn: null });
    render(<RemotesPanel />);

    fireEvent.click(await screen.findByRole("button", { name: "Connect GitHub account…" }));

    expect(useUi.getState()).toMatchObject({
      repoSettingsOpen: false,
      settingsOpen: true,
      settingsTab: "accounts",
      accountsConnectIntent: "github",
      settingsReturn: { repoPath: "/repo", repoName: "GitLane", remote: "origin", accountIdsBefore: [ghes.id] },
    });
  });

  it("hands the clicked secondary Gitea remote's authority, webRoot, and username into onboarding prefill", async () => {
    const primary: RemoteInfo = {
      name: "origin",
      fetchUrl: "https://alice@git1.example.com:3000/alice/repo.git",
      pushUrl: "https://alice@git1.example.com:3000/alice/repo.git",
      isDefault: true,
      forgeOverride: ForgeKind.Gitea,
    };
    const secondary: RemoteInfo = {
      name: "backup",
      fetchUrl: "https://bob@git2.example.com:3001/git/bob/repo.git",
      pushUrl: "https://bob@git2.example.com:3001/git/bob/repo.git",
      isDefault: false,
      forgeOverride: ForgeKind.Gitea,
      webUrlOverride: "https://git2.example.com:3001/git",
    };
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "list_remotes" ? [primary, secondary] : []),
    );
    useAccounts.setState({ accounts: [], providerTokens: {}, repoRemoteAccountIds: {}, forgeAuth: [] });
    useRepo.setState({ forge: null });
    useUi.setState({
      repoSettingsOpen: true,
      settingsOpen: false,
      settingsReturn: null,
      accountsConnectPrefill: null,
    });

    render(<RemotesPanel />);
    const buttons = await screen.findAllByRole("button", { name: "Connect Gitea account…" });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1]);

    expect(useUi.getState()).toMatchObject({
      repoSettingsOpen: false,
      settingsOpen: true,
      settingsTab: "accounts",
      accountsConnectIntent: ForgeKind.Gitea,
      accountsConnectPrefill: {
        host: "git2.example.com:3001",
        username: "bob",
        webRoot: "https://git2.example.com:3001/git",
        replaceToken: false,
      },
      settingsReturn: { repoPath: "/repo", repoName: "GitLane", remote: "backup", accountIdsBefore: [] },
    });
  });

  it("keeps provider, host, username, and webRoot aligned for a split-provider fetch/push remote", async () => {
    const split: RemoteInfo = {
      name: "origin",
      fetchUrl: "https://alice@github.com/alice/repo.git",
      pushUrl: "https://bob@git.example.com:3000/git/bob/repo.git",
      isDefault: true,
      forgeOverride: ForgeKind.Gitea,
    };
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "list_remotes" ? [split] : []),
    );
    useAccounts.setState({ accounts: [], providerTokens: {}, repoRemoteAccountIds: {}, forgeAuth: [] });
    useRepo.setState({ forge: null });
    useUi.setState({
      repoSettingsOpen: true,
      settingsOpen: false,
      settingsReturn: null,
      accountsConnectPrefill: null,
    });

    render(<RemotesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Connect Gitea account…" }));

    expect(useUi.getState()).toMatchObject({
      repoSettingsOpen: false,
      settingsOpen: true,
      settingsTab: "accounts",
      accountsConnectIntent: ForgeKind.Gitea,
      accountsConnectPrefill: {
        host: "git.example.com:3000",
        username: "bob",
        webRoot: "https://git.example.com:3000/git",
        replaceToken: false,
      },
      settingsReturn: { repoPath: "/repo", repoName: "GitLane", remote: "origin", accountIdsBefore: [] },
    });
  });
});

describe("RemotesPanel — self-hosted Gitea override & Detect", () => {
  const CUSTOM_ORIGIN: RemoteInfo = {
    name: "origin",
    fetchUrl: "https://git.example.com:3000/alice/acme-api.git",
    pushUrl: "https://git.example.com:3000/alice/acme-api.git",
    isDefault: true,
  };

  it("shows Set forge… on unrecognized custom-port remotes, probes via Detect, and saves forge config without rewriting remote URL", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "list_remotes") return Promise.resolve([CUSTOM_ORIGIN]);
      if (cmd === "probe_remote_forge") {
        return Promise.resolve({ kind: ForgeKind.Gitea, version: "1.22.3", webUrl: "https://git.example.com:3000" });
      }
      if (cmd === "set_remote_forge_config") return Promise.resolve(null);
      return Promise.resolve([]);
    });

    render(<RemotesPanel />);

    // Host pill and summary card both preserve the custom port.
    expect(await screen.findAllByText("git.example.com:3000")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Set forge…" }));

    fireEvent.click(screen.getByRole("button", { name: "Detect" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("probe_remote_forge", {
        webUrl: "https://git.example.com:3000",
      }),
    );
    expect(await screen.findByText("Detected Gitea 1.22.3")).toBeInTheDocument();
    expect(screen.getByLabelText("Forge type for origin")).toHaveValue(ForgeKind.Gitea);

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("set_remote_forge_config", {
        path: "/repo",
        name: "origin",
        forge: ForgeKind.Gitea,
        webUrl: null,
      }),
    );
    expect(invokeMock).not.toHaveBeenCalledWith("set_remote_url", expect.anything());
  });

  it("blocks Save on an invalid Web & API Base URL override", async () => {
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "list_remotes" ? [CUSTOM_ORIGIN] : []),
    );
    render(<RemotesPanel />);

    fireEvent.click(await screen.findByRole("button", { name: "Set forge…" }));
    fireEvent.change(screen.getByLabelText("Web and API base URL for origin"), {
      target: { value: "https://user:pass@git.example.com:3000" },
    });

    expect(screen.getByText(/cannot include embedded username or password/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("surfaces Gitea keychain account label in RemoteSummaryCard for overridden custom-port remote", async () => {
    const giteaOrigin: RemoteInfo = {
      ...CUSTOM_ORIGIN,
      forgeOverride: ForgeKind.Gitea,
    };
    const giteaToken: StoredProviderToken = {
      provider: "gitea",
      credentialHost: "git.example.com:3000",
      accountId: "tok-gitea",
      login: "alice",
      savedAt: 1,
    };
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "list_remotes" ? [giteaOrigin] : []),
    );
    useRepo.setState({
      remotes: [giteaOrigin],
      forge: {
        hasRemote: true,
        kind: ForgeKind.Gitea,
        forge: "Gitea",
        host: "git.example.com:3000",
        webUrl: "https://git.example.com:3000/alice/acme-api",
      },
    });
    useAccounts.setState({
      loadForgeAuth: vi.fn(),
      accounts: [],
      repoRemoteAccountIds: {},
      forgeAuth: [],
      providerTokens: { "git.example.com:3000\0alice": giteaToken },
    });

    render(<RemotesPanel />);
    expect(await screen.findByText("Pull requests enabled")).toBeInTheDocument();
    expect(screen.getByText("@alice")).toBeInTheDocument();
  });

  it("ignores delayed Detect results after editing the URL and probing another server", async () => {
    const deferred = <T,>() => {
      let resolve!: (value: T) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };
    const firstProbe = deferred<{ kind: string; version: string; webUrl: string }>();
    const secondProbe = deferred<{ kind: string; version: string; webUrl: string }>();
    let probeCalls = 0;

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "list_remotes") return Promise.resolve([CUSTOM_ORIGIN]);
      if (cmd === "probe_remote_forge") {
        probeCalls += 1;
        return probeCalls === 1 ? firstProbe.promise : secondProbe.promise;
      }
      return Promise.resolve([]);
    });

    render(<RemotesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Set forge…" }));

    // Start probing server A.
    fireEvent.click(screen.getByRole("button", { name: "Detect" }));
    expect(screen.getByText(/Probing server/i)).toBeInTheDocument();

    // Edit URL to server B and start probing server B.
    fireEvent.change(screen.getByLabelText("URL for origin"), {
      target: { value: "https://forge.example.org:8443/alice/acme-api.git" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Detect" }));

    // Server B resolves first with Forgejo.
    secondProbe.resolve({
      kind: ForgeKind.Forgejo,
      version: "9.0.1",
      webUrl: "https://forge.example.org:8443",
    });
    expect(await screen.findByText("Detected Forgejo 9.0.1")).toBeInTheDocument();
    expect(screen.getByLabelText("Forge type for origin")).toHaveValue(ForgeKind.Forgejo);

    // Delayed response from server A arrives later and must NOT overwrite server B's result.
    firstProbe.resolve({
      kind: ForgeKind.Gitea,
      version: "1.22.3",
      webUrl: "https://git.example.com:3000",
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.getByText("Detected Forgejo 9.0.1")).toBeInTheDocument();
    expect(screen.getByLabelText("Forge type for origin")).toHaveValue(ForgeKind.Forgejo);
  });

  it("ignores delayed Detect completions and errors after manual selection or cancel/reopen", async () => {
    const deferred = <T,>() => {
      let resolve!: (value: T) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };
    const manualRace = deferred<{ kind: string; version: string; webUrl: string }>();
    const cancelRace = deferred<{ kind: string; version: string; webUrl: string }>();
    let probeCalls = 0;

    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "list_remotes") return Promise.resolve([CUSTOM_ORIGIN]);
      if (cmd === "probe_remote_forge") {
        probeCalls += 1;
        return probeCalls === 1 ? manualRace.promise : cancelRace.promise;
      }
      return Promise.resolve([]);
    });

    render(<RemotesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Set forge…" }));

    // Manual selection invalidates an in-flight probe.
    fireEvent.click(screen.getByRole("button", { name: "Detect" }));
    fireEvent.change(screen.getByLabelText("Forge type for origin"), {
      target: { value: ForgeKind.GitLab },
    });
    manualRace.resolve({
      kind: ForgeKind.Gitea,
      version: "1.22.3",
      webUrl: "https://git.example.com:3000",
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.getByLabelText("Forge type for origin")).toHaveValue(ForgeKind.GitLab);
    expect(screen.queryByText(/Detected Gitea/i)).toBeNull();

    // Cancel + reopen invalidates a delayed probe failure.
    fireEvent.click(screen.getByRole("button", { name: "Detect" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Set forge…" }));
    cancelRace.reject(new Error("connection timed out"));
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByText(/connection timed out/i)).toBeNull();
    expect(screen.getByLabelText("Forge type for origin")).toHaveValue("");
  });

  it("probes the inferred reverse-proxy subpath on unclassified HTTP remotes before forge selection", async () => {
    const subpathOrigin: RemoteInfo = {
      name: "origin",
      fetchUrl: "https://git.example.com:3000/git/alice/repo.git",
      pushUrl: "https://git.example.com:3000/git/alice/repo.git",
      isDefault: true,
    };
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "list_remotes") return Promise.resolve([subpathOrigin]);
      if (cmd === "probe_remote_forge") {
        return Promise.resolve({
          kind: ForgeKind.Gitea,
          version: "1.23.4",
          webUrl: "https://git.example.com:3000/git",
        });
      }
      return Promise.resolve([]);
    });

    render(<RemotesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Set forge…" }));
    fireEvent.click(screen.getByRole("button", { name: "Detect" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("probe_remote_forge", {
        webUrl: "https://git.example.com:3000/git",
      }),
    );
    expect(await screen.findByText(/Detected Gitea/i)).toBeInTheDocument();
  });
});

describe("RemotesPanel deep links", () => {
  const scrollIntoView = vi.fn();
  beforeEach(() => {
    scrollIntoView.mockReset();
    Element.prototype.scrollIntoView = scrollIntoView;
    routeInvoke(() => Promise.resolve(""));
  });
  // Scrolling and clearing run in effects, which can land after the field is found.
  const intent = () => useUi.getState().repoSettingsRemotesIntent;

  it("opens the named remote's editor, focused and in view, once", async () => {
    useUi.setState({ repoSettingsRemotesIntent: { kind: "edit", remote: "origin" } });
    const { unmount } = render(<RemotesPanel />);
    expect(await screen.findByLabelText("URL for origin")).toHaveFocus();
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(intent()).toBeNull());

    unmount();
    render(<RemotesPanel />);
    expect(await screen.findByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(screen.queryByLabelText("URL for origin")).toBeNull();
  });

  it("opens the Add remote form with its name focused", async () => {
    useUi.setState({ repoSettingsRemotesIntent: { kind: "add" } });
    render(<RemotesPanel />);
    expect(await screen.findByLabelText("Remote name")).toHaveFocus();
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(intent()).toBeNull());
  });

  it("clears a target whose remote is gone, editing nothing", async () => {
    useUi.setState({ repoSettingsRemotesIntent: { kind: "edit", remote: "gone" } });
    render(<RemotesPanel />);
    await screen.findByRole("button", { name: "Edit" });
    await waitFor(() => expect(intent()).toBeNull());
    expect(screen.queryByLabelText("URL for origin")).toBeNull();
  });
});

describe("RemotesPanel protocol switch", () => {
  const openEditor = async (url: string, over: Partial<RemoteInfo> = {}) => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "list_remotes") return Promise.resolve([{ ...ORIGIN, fetchUrl: url, pushUrl: url, ...over }]);
      if (cmd === "set_remote_url") return Promise.reject("fatal: locked");
      return Promise.resolve([]);
    });
    render(<RemotesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  };
  const field = () => screen.getByLabelText("URL for origin");
  const protocol = (name: "HTTPS" | "SSH") => screen.getByRole("radio", { name });

  it("rewrites the URL, saves it, and keeps it when the save fails", async () => {
    await openEditor("https://alice@github.com/org/repo.git");
    expect(protocol("HTTPS")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(protocol("SSH"));
    expect(field()).toHaveValue("git@github.com:org/repo.git");

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_remote_url",
        expect.objectContaining({ url: "git@github.com:org/repo.git" }),
      ),
    );
    await waitFor(() => expect(useNotifications.getState().toasts).not.toHaveLength(0));
    expect(field()).toHaveValue("git@github.com:org/repo.git");
  });

  it("restores the exact original on an unedited toggle back, with a port hint meanwhile", async () => {
    const original = "https://alice@git.example.com:8443/org/repo.git";
    await openEditor(original);
    fireEvent.click(protocol("SSH"));
    expect(field()).toHaveValue("ssh://git@git.example.com:8443/org/repo.git");
    expect(screen.getByText(/Check the SSH port: HTTP port 8443/)).toBeInTheDocument();
    fireEvent.click(protocol("HTTPS"));
    expect(field()).toHaveValue(original);
    expect(screen.queryByText(/Check the SSH port/)).toBeNull();
  });

  it("converts the edited text instead of restoring once the URL was changed", async () => {
    await openEditor("ssh://git@git.example.com:2222/org/repo.git");
    fireEvent.click(protocol("HTTPS"));
    fireEvent.change(field(), { target: { value: "https://git.example.com/org/other.git" } });
    fireEvent.click(protocol("SSH"));
    expect(field()).toHaveValue("git@git.example.com:org/other.git");
  });

  it("uses the saved Web URL only while the host still matches", async () => {
    await openEditor("ssh://git@git.example.com:2222/org/repo.git", {
      forgeOverride: "gitea",
      webUrlOverride: "https://git.example.com:8443/gitea",
    });
    fireEvent.click(protocol("HTTPS"));
    expect(field()).toHaveValue("https://git.example.com:8443/gitea/org/repo.git");
    fireEvent.change(field(), { target: { value: "git@gitlab.com:team/app.git" } });
    fireEvent.click(protocol("HTTPS"));
    expect(field()).toHaveValue("https://gitlab.com/team/app.git");
  });

  it("blocks a redacted URL from switching and saving, and says why", async () => {
    await openEditor("https://***@github.com/org/repo.git");
    expect(protocol("HTTPS")).toBeDisabled();
    expect(protocol("SSH")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText(/Redacted credentials cannot be saved/)).toBeInTheDocument();
  });

  it("still saves a forge choice while the redacted URL is left alone", async () => {
    await openEditor("https://***@git.example.com/org/repo.git");
    fireEvent.change(screen.getByLabelText("Forge type for origin"), { target: { value: "gitea" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("set_remote_forge_config", expect.objectContaining({ forge: "gitea" })),
    );
    expect(invokeMock).not.toHaveBeenCalledWith("set_remote_url", expect.anything());
  });

  it("warns before a switch replaces a separate push URL", async () => {
    const pushUrl = "https://github.com/alice/repo.git";
    await openEditor("https://github.com/org/repo.git", { pushUrl });
    expect(screen.queryByText(/separate push URL/)).toBeNull();
    fireEvent.click(protocol("SSH"));
    expect(screen.getByText(/separate push URL/)).toHaveTextContent(pushUrl);
  });

  it("switches the Add remote form too, inferring a Gitea subpath from the typed URL", async () => {
    routeInvoke(() => Promise.resolve(""));
    render(<RemotesPanel />);
    await openAddForm();
    fireEvent.change(screen.getByLabelText("Remote URL"), {
      target: { value: "https://gitea.example.com/gitea/org/repo.git" },
    });
    fireEvent.click(protocol("SSH"));
    expect(screen.getByLabelText("Remote URL")).toHaveValue("git@gitea.example.com:org/repo.git");
  });
});
