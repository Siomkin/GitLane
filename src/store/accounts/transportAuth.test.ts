import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForgeKind, type ForgeAuthStatus, type RepoSummary } from "@/lib/api";
import { emptyIpcInvoke, emptyIpcPayload } from "@/test/ipcFixtures";
import { useRepo } from "@/store/repo";
import { useAccounts, type Account } from "@/store/accounts";
import { readRemoteTokenChoice, writeRemoteTokenChoice } from "@/store/accountsStorage";
import { useNotifications } from "@/store/notifications";
import { usePulls } from "@/store/pulls";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const path = "repo-under-test";
const summary: RepoSummary = { path, workdir: path, headBranch: "main", headOid: "abc", detached: false, unborn: false, isWorktree: false };

const account: Account = {
  id: "gh:github.com:1",
  forge: "GitHub",
  provider: "gh",
  host: "github.com",
  accountId: "1",
  login: "octocat",
  label: "octocat",
  username: "octocat",
  name: "Octo Cat",
  email: "octo@example.com",
  color: "#5b8def",
  ref: { provider: "gh", host: "github.com", accountId: "1", login: "octocat" },
  active: true,
  healthy: true,
  healthError: "",
};

const identityCmds = (calls: unknown[][]) =>
  calls.filter(([cmd]) => cmd === "set_repo_identity" || cmd === "clear_repo_identity");

const remoteInfo = (name: string, url: string, isDefault = false) => ({
  name,
  fetchUrl: url,
  pushUrl: url,
  isDefault,
});
const origin = remoteInfo("origin", "https://github.com/owner/repo.git", true);
const bucket = remoteInfo("bucket", "https://alice@bitbucket.org/team/repo.git");
const loadPullRequests = usePulls.getState().loadPullRequests;

beforeEach(() => {
  localStorage.clear();
  invokeMock.mockReset();
  invokeMock.mockImplementation(emptyIpcInvoke);
  useRepo.setState({ summary, remotes: [] });
  useNotifications.setState({ toasts: [] });
  usePulls.setState({ loadPullRequests });
  useAccounts.setState({
    accounts: [account],
    repoAccountId: null,
    repoRemoteAccountIds: {},
    repoBindingKey: null,
    repoAccountRef: null,
    repoIdentity: null,
  });
});

describe("per-remote accounts — choosing a keychain token", () => {
  const originAs = (user: string) => remoteInfo("origin", `https://${user}@github.com/owner/repo.git`, true);
  const token = (login: string) =>
    ({ provider: "github", credentialHost: "github.com", accountId: `${login}-token`, login, savedAt: 1 }) as const;
  const save = (login: string) => {
    const key = `github.com\u0000${login.toLowerCase()}`;
    useAccounts.setState({ providerTokens: { [key]: token(login) } });
    return `token:${key}`;
  };
  const remotesAfterWrite = (remote: ReturnType<typeof remoteInfo>) =>
    invokeMock.mockImplementation(async (cmd: string) =>
      cmd === "list_remotes" ? [remote] : emptyIpcPayload(cmd),
    );
  const storedBinding = () => JSON.parse(localStorage.getItem("gitlane.repoAccounts") ?? "{}")[path];

  beforeEach(() => {
    usePulls.setState({ loadPullRequests: vi.fn().mockResolvedValue(undefined) });
    useRepo.setState({
      remotes: [originAs("octocat")],
      forge: { hasRemote: true, kind: ForgeKind.GitHub, forge: "GitHub", host: "github.com", webUrl: "" },
    });
    // A gh binding from before the choice: it must not keep PRs on gh.
    localStorage.setItem("gitlane.repoAccounts", JSON.stringify({ [path]: { version: 2, ...account.ref } }));
    useAccounts.setState({ repoAccountId: account.id, repoAccountRef: account.ref });
  });

  afterEach(() => {
    useAccounts.setState({ providerTokens: {} });
    useRepo.setState({ forge: null });
  });

  it("clears the URL username for a token whose login a gh account shares, and moves git and PRs to it", async () => {
    const choice = save("Octocat");
    remotesAfterWrite(origin);

    await useAccounts.getState().setRemoteAccount("origin", choice);

    expect(invokeMock).toHaveBeenCalledWith("set_remote_username", { path, name: "origin", username: null });
    expect(storedBinding()).toEqual({ version: 2, unbound: true });
    expect(useAccounts.getState().repoAccountRef).toBeNull();
    expect(useAccounts.getState().prAccountRef()).toEqual({
      provider: "native",
      host: "github.com",
      accountId: "Octocat-token",
      login: "Octocat",
    });
    expect(useAccounts.getState().transportAuthForRemote("origin")).toMatchObject({
      mode: "providerToken",
      providerAccountId: "Octocat-token",
    });
  });

  it("writes the login of a token no gh account shares, and moves git and PRs to it", async () => {
    const choice = save("other");
    remotesAfterWrite(originAs("other"));

    await useAccounts.getState().setRemoteAccount("origin", choice);

    expect(invokeMock).toHaveBeenCalledWith("set_remote_username", { path, name: "origin", username: "other" });
    expect(storedBinding()).toEqual({ version: 2, unbound: true });
    expect(useAccounts.getState().prAccountRef()).toMatchObject({ provider: "native", accountId: "other-token" });
    expect(useAccounts.getState().transportAuthForRemote("origin")).toMatchObject({
      mode: "providerToken",
      username: "other",
      providerAccountId: "other-token",
    });
  });

  describe("with a newer token on the host", () => {
    const sharedKey = "github.com\u0000octocat";
    const choice = `token:${sharedKey}`;
    const newer = { ...token("newer"), savedAt: 2 };
    const auth = () => useAccounts.getState().transportAuthForRemote("origin");

    beforeEach(() => {
      useAccounts.setState({ providerTokens: { [sharedKey]: token("Octocat"), "github.com\u0000newer": newer } });
      remotesAfterWrite(origin);
    });

    it("uses the chosen same-login token for git and PRs", async () => {
      await useAccounts.getState().setRemoteAccount("origin", choice);

      expect(auth()).toMatchObject({ mode: "providerToken", providerAccountId: "Octocat-token" });
      expect(useAccounts.getState().prAccountRef()).toMatchObject({ accountId: "Octocat-token" });
      expect(useAccounts.getState().prAuthFor(ForgeKind.GitHub).label).toBe("@Octocat");
    });

    it("forgets the choice when the remote moves to gh", async () => {
      await useAccounts.getState().setRemoteAccount("origin", choice);
      await useAccounts.getState().setRemoteAccount("origin", account.id);

      expect(readRemoteTokenChoice(path, "origin")).toBeUndefined();
    });

    it("falls back to the newest token once the chosen one is signed out", async () => {
      await useAccounts.getState().setRemoteAccount("origin", choice);
      useAccounts.setState({ providerTokens: { "github.com\u0000newer": newer } });

      expect(auth()).toMatchObject({ providerAccountId: "newer-token" });
    });

    it("keeps the choice when the repository moves", async () => {
      await useAccounts.getState().setRemoteAccount("origin", choice);
      useAccounts.getState().migrateRepoBindings(path, "moved-repo");

      expect(readRemoteTokenChoice("moved-repo", "origin")).toBe(sharedKey);
      expect(readRemoteTokenChoice(path, "origin")).toBeUndefined();
    });
  });

  it("goes back to gh when the gh account is chosen with a token still saved", async () => {
    save("Octocat");
    useRepo.setState({ remotes: [origin] });
    remotesAfterWrite(originAs("octocat"));

    await useAccounts.getState().setRemoteAccount("origin", account.id);

    expect(invokeMock).toHaveBeenCalledWith("set_remote_username", { path, name: "origin", username: "octocat" });
    expect(useAccounts.getState().transportAuthForRemote("origin")).toMatchObject({ mode: "githubGh" });
  });

  it("ignores a stale legacy gh binding on a bare GitHub HTTPS remote when a keychain token is active", () => {
    save("Octocat");
    useRepo.setState({ summary, remotes: [origin] });
    // Legacy v2 gh binding left in localStorage from before the keychain token existed.
    localStorage.setItem("gitlane.repoAccounts", JSON.stringify({ [path]: { version: 2, ...account.ref } }));

    useAccounts.getState().syncRepoAccount(path);

    expect(useAccounts.getState().repoAccountRef).toBeNull();
    expect(useAccounts.getState().prAccountRef()).toEqual({
      provider: "native",
      host: "github.com",
      accountId: "Octocat-token",
      login: "Octocat",
    });
    expect(invokeMock).not.toHaveBeenCalledWith("set_remote_username", expect.anything());
  });

  it("still uses the gh account when the GitHub HTTPS remote URL explicitly pins its username", () => {
    save("Octocat");
    useRepo.setState({ summary, remotes: [originAs("octocat")] });

    useAccounts.getState().syncRepoAccount(path);

    expect(useAccounts.getState().repoAccountRef).toEqual(account.ref);
    expect(useAccounts.getState().prAccountRef()).toEqual(account.ref);
  });

  it("keeps a stored gh PR binding on an SSH remote even when a keychain token exists", () => {
    save("Octocat");
    useRepo.setState({ summary, remotes: [remoteInfo("origin", "git@github.com:owner/repo.git", true)] });
    localStorage.setItem("gitlane.repoAccounts", JSON.stringify({ [path]: { version: 2, ...account.ref } }));

    useAccounts.getState().syncRepoAccount(path);

    expect(useAccounts.getState().repoAccountRef).toEqual(account.ref);
    expect(useAccounts.getState().prAccountRef()).toEqual(account.ref);
  });
});

describe("per-remote accounts — git-native (URL username, gitcredentials(7))", () => {
  const originWithUser = remoteInfo("origin", "https://octocat@github.com/owner/repo.git", true);

  it("derives the per-remote accounts from the remote URLs' usernames", () => {
    useRepo.setState({ summary, remotes: [originWithUser, bucket] });

    useAccounts.getState().syncRepoAccount(path);

    expect(useAccounts.getState().repoRemoteAccountIds).toEqual({
      origin: account.id, // https://octocat@github.com → @octocat
      bucket: null, // no matching gh login on bitbucket.org
    });
    // The default remote's derived account also drives the PR mirror.
    expect(useAccounts.getState().repoAccountId).toBe(account.id);
    // Nothing is persisted app-side — git config is the source of truth.
    expect(localStorage.getItem("gitlane.repoAccounts")).toBeNull();
  });

  it("a URL without a username derives no account (system credential lookup)", () => {
    useRepo.setState({ summary, remotes: [origin, bucket] });
    useAccounts.setState({ activeAccountId: account.id });

    useAccounts.getState().syncRepoAccount(path);

    expect(useAccounts.getState().repoRemoteAccountIds).toEqual({ origin: null, bucket: null });
    // The default HTTPS remote is the source of truth for the provider account:
    // no URL username means system git credentials and no PR account selected.
    expect(useAccounts.getState().repoAccountId).toBeNull();
  });

  it("migrates a v2 PR account onto a plain HTTPS default remote", async () => {
    localStorage.setItem("gitlane.repoAccounts", JSON.stringify({ [path]: { version: 2, ...account.ref } }));
    useRepo.setState({ summary, remotes: [origin] });
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "list_remotes") return [originWithUser];
      return emptyIpcPayload(cmd);
    });

    useAccounts.getState().syncRepoAccount(path);

    expect(useAccounts.getState().repoRemoteAccountIds).toEqual({ origin: null });
    // The stored binding remains available while the one-shot URL migration runs.
    expect(useAccounts.getState().repoAccountId).toBe(account.id);
    expect(useAccounts.getState().repoAccountRef).toEqual(account.ref);
    await vi.waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("set_remote_username", {
        path,
        name: "origin",
        username: "octocat",
      }),
    );
  });

  it("migrates interim v3 remote bindings into git URL usernames", async () => {
    localStorage.setItem(
      "gitlane.repoAccounts",
      JSON.stringify({
        [path]: {
          version: 3,
          remotes: {
            origin: account.ref,
            bucket: { unbound: true },
          },
        },
      }),
    );
    useRepo.setState({ summary, remotes: [origin, bucket] });
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "list_remotes") return [originWithUser, bucket];
      return emptyIpcPayload(cmd);
    });

    useAccounts.getState().syncRepoAccount(path);

    expect(useAccounts.getState().repoAccountId).toBe(account.id);
    await vi.waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("set_remote_username", {
        path,
        name: "origin",
        username: "octocat",
      }),
    );
    expect(invokeMock).not.toHaveBeenCalledWith("set_remote_username", {
      path,
      name: "bucket",
      username: null,
    });
    await vi.waitFor(() => {
      const stored = JSON.parse(localStorage.getItem("gitlane.repoAccounts") ?? "{}");
      expect(stored[path]).toEqual({ version: 2, ...account.ref });
    });
  });

  it("does not delete interim v3 bindings before accounts are loaded", async () => {
    const entry = {
      version: 3,
      remotes: {
        origin: account.ref,
      },
    };
    localStorage.setItem("gitlane.repoAccounts", JSON.stringify({ [path]: entry }));
    useAccounts.setState({ accounts: [], activeAccountId: account.id });
    useRepo.setState({ summary, remotes: [origin] });

    useAccounts.getState().syncRepoAccount(path);

    expect(invokeMock).not.toHaveBeenCalledWith("set_remote_username", expect.anything());
    expect(JSON.parse(localStorage.getItem("gitlane.repoAccounts") ?? "{}")[path]).toEqual(entry);
    expect(useAccounts.getState().repoAccountId).toBeNull();
  });

  it("keeps unresolved interim v3 bindings for a later account refresh", async () => {
    const entry = {
      version: 3,
      remotes: {
        origin: account.ref,
        bucket: { provider: "gh", host: "github.com", accountId: "missing", login: "missing" },
      },
    };
    localStorage.setItem("gitlane.repoAccounts", JSON.stringify({ [path]: entry }));
    useRepo.setState({ summary, remotes: [origin, bucket] });

    useAccounts.getState().syncRepoAccount(path);

    expect(invokeMock).not.toHaveBeenCalledWith("set_remote_username", expect.anything());
    expect(JSON.parse(localStorage.getItem("gitlane.repoAccounts") ?? "{}")[path]).toEqual(entry);
  });

  it("setRemoteAccount writes the default remote username and updates the legacy PR binding", async () => {
    useRepo.setState({ summary, remotes: [origin, bucket] });
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "list_remotes") return [originWithUser, bucket];
      return emptyIpcPayload(cmd);
    });

    await useAccounts.getState().setRemoteAccount("origin", account.id);

    expect(invokeMock).toHaveBeenCalledWith("set_remote_username", {
      path,
      name: "origin",
      username: "octocat",
    });
    expect(JSON.parse(localStorage.getItem("gitlane.repoAccounts") ?? "{}")[path]).toEqual({
      version: 2,
      ...account.ref,
    });
    // No identity writes from a push-auth change (two-tier safety).
    expect(identityCmds(invokeMock.mock.calls)).toHaveLength(0);
  });

  it("does not publish a PR account when the default HTTPS remote update fails", async () => {
    localStorage.setItem(
      "gitlane.repoAccounts",
      JSON.stringify({ [path]: { version: 2, unbound: true } }),
    );
    useRepo.setState({ summary, remotes: [origin] });
    const loadPrs = vi.fn().mockResolvedValue(undefined);
    usePulls.setState({ loadPullRequests: loadPrs });
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "set_remote_username") throw new Error("remote config is read-only");
      return emptyIpcPayload(cmd);
    });

    await useAccounts.getState().setRepoAccount(account.id);

    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(useAccounts.getState().repoAccountId).toBeNull();
    expect(useAccounts.getState().repoAccountRef).toBeNull();
    expect(JSON.parse(localStorage.getItem("gitlane.repoAccounts") ?? "{}")[path]).toEqual({
      version: 2,
      unbound: true,
    });
    expect(invokeMock).not.toHaveBeenCalledWith("list_remotes", expect.anything());
    expect(loadPrs).not.toHaveBeenCalled();
    expect(useNotifications.getState().toasts.slice(-1)[0]?.title).toContain(
      "remote config is read-only",
    );
  });

  it("does not clear the PR account when stripping the HTTPS username fails", async () => {
    localStorage.setItem(
      "gitlane.repoAccounts",
      JSON.stringify({ [path]: { version: 2, ...account.ref } }),
    );
    useAccounts.setState({ repoAccountId: account.id, repoAccountRef: account.ref });
    useRepo.setState({ summary, remotes: [originWithUser] });
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "set_remote_username") throw new Error("cannot rewrite remote");
      return emptyIpcPayload(cmd);
    });

    await useAccounts.getState().setRepoAccount(null);

    expect(useAccounts.getState().repoAccountId).toBe(account.id);
    expect(useAccounts.getState().repoAccountRef).toEqual(account.ref);
    expect(JSON.parse(localStorage.getItem("gitlane.repoAccounts") ?? "{}")[path]).toEqual({
      version: 2,
      ...account.ref,
    });
    expect(invokeMock).not.toHaveBeenCalledWith("list_remotes", expect.anything());
  });

  it("clearing the default remote strips the URL username and clears the legacy PR binding", async () => {
    localStorage.setItem("gitlane.repoAccounts", JSON.stringify({ [path]: { version: 2, ...account.ref } }));
    useRepo.setState({ summary, remotes: [originWithUser, bucket] });
    const loadPrs = vi.fn().mockResolvedValue(undefined);
    usePulls.setState({ loadPullRequests: loadPrs });
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "list_remotes") return [origin, bucket];
      return emptyIpcPayload(cmd);
    });

    await useAccounts.getState().setRemoteAccount("origin", null);

    expect(invokeMock).toHaveBeenCalledWith("set_remote_username", {
      path,
      name: "origin",
      username: null,
    });
    expect(JSON.parse(localStorage.getItem("gitlane.repoAccounts") ?? "{}")[path]).toEqual({
      version: 2,
      unbound: true,
    });
    expect(useAccounts.getState().repoAccountId).toBeNull();
    expect(loadPrs).toHaveBeenCalledTimes(1);
    expect(useNotifications.getState().toasts).toHaveLength(0);
  });

  it("setRepoAccount(null) also refreshes PRs when it clears a plain HTTPS default remote", async () => {
    localStorage.setItem("gitlane.repoAccounts", JSON.stringify({ [path]: { version: 2, ...account.ref } }));
    useRepo.setState({ summary, remotes: [originWithUser] });
    const loadPrs = vi.fn().mockResolvedValue(undefined);
    usePulls.setState({ loadPullRequests: loadPrs });
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "list_remotes") return [origin];
      return emptyIpcPayload(cmd);
    });

    await useAccounts.getState().setRepoAccount(null);

    expect(invokeMock).toHaveBeenCalledWith("set_remote_username", {
      path,
      name: "origin",
      username: null,
    });
    expect(loadPrs).toHaveBeenCalledTimes(1);
  });

  it("does not fall back to the active account when a stored binding cannot resolve", () => {
    localStorage.setItem(
      "gitlane.repoAccounts",
      JSON.stringify({
        [path]: { version: 2, provider: "gh", host: "github.com", accountId: "missing", login: "missing" },
      }),
    );
    useAccounts.setState({ activeAccountId: account.id });
    useRepo.setState({ summary, remotes: [] });

    useAccounts.getState().syncRepoAccount(path);

    expect(useAccounts.getState().repoAccountId).toBeNull();
    expect(useAccounts.getState().repoAccountRef).toBeNull();
  });

  it("refuses to bind an SSH remote (the SSH key is the account)", async () => {
    const lab = remoteInfo("lab", "git@gitlab.com:group/repo.git");
    useRepo.setState({ summary, remotes: [origin, lab] });
    invokeMock.mockClear();

    await useAccounts.getState().setRemoteAccount("lab", account.id);

    expect(invokeMock).not.toHaveBeenCalledWith("set_remote_username", expect.anything());
  });

  it("transportAuthForRemote maps GitHub to gh and non-GitHub to credential helpers", () => {
    useRepo.setState({ summary, remotes: [originWithUser, bucket] });
    useAccounts.getState().syncRepoAccount(path);

    expect(useAccounts.getState().transportAuthForRemote("origin")).toEqual({
      mode: "githubGh",
      host: "github.com",
      credentialHost: "github.com",
      username: "octocat",
      accountRef: account.ref,
    });
    expect(useAccounts.getState().transportAuthForRemote("bucket")).toEqual({
      mode: "credentialHelper",
      host: "bitbucket.org",
      credentialHost: "bitbucket.org",
      username: "alice",
    });
  });

  it("selects independent accounts for a remote's split fetch and push authorities", () => {
    const fetchAccount: Account = {
      ...account,
      id: "gh:fetch.github.com:fetch-account",
      host: "fetch.github.com",
      accountId: "fetch-account",
      login: "fetch-user",
      username: "fetch-user",
      ref: {
        provider: "gh",
        host: "fetch.github.com",
        accountId: "fetch-account",
        login: "fetch-user",
      },
    };
    const pushAccount: Account = {
      ...account,
      id: "gh:push.github.com:push-account",
      host: "push.github.com",
      accountId: "push-account",
      login: "push-user",
      username: "push-user",
      ref: {
        provider: "gh",
        host: "push.github.com",
        accountId: "push-account",
        login: "push-user",
      },
    };
    useAccounts.setState({ accounts: [fetchAccount, pushAccount] });
    useRepo.setState({
      summary,
      remotes: [
        {
          name: "origin",
          fetchUrl: "https://fetch-user@fetch.github.com/owner/repo.git",
          pushUrl: "https://push-user@push.github.com/owner/repo.git",
          isDefault: true,
        },
      ],
    });

    expect(useAccounts.getState().transportAuthForRemote("origin", "fetch")).toEqual({
      mode: "githubGh",
      host: "fetch.github.com",
      credentialHost: "fetch.github.com",
      username: "fetch-user",
      accountRef: fetchAccount.ref,
    });
    // Push remains the default direction for existing push-family callers.
    expect(useAccounts.getState().transportAuthForRemote("origin")).toEqual({
      mode: "githubGh",
      host: "push.github.com",
      credentialHost: "push.github.com",
      username: "push-user",
      accountRef: pushAccount.ref,
    });
  });

  it("matches www GitHub remotes to github.com accounts while preserving helper scope", () => {
    useRepo.setState({
      summary,
      remotes: [remoteInfo("origin", "https://octocat@www.github.com/owner/repo.git", true)],
    });
    useAccounts.getState().syncRepoAccount(path);

    expect(useAccounts.getState().repoRemoteAccountIds).toEqual({ origin: account.id });
    expect(useAccounts.getState().repoAccountId).toBe(account.id);
    expect(useAccounts.getState().transportAuthForRemote("origin")).toEqual({
      mode: "githubGh",
      host: "github.com",
      credentialHost: "www.github.com",
      username: "octocat",
      accountRef: account.ref,
    });
  });

  it("transportAuthForRemote wires glab for a signed-in GitLab remote, even with no URL username", () => {
    const glabStatus: ForgeAuthStatus = {
      provider: "gitlab",
      forge: "GitLab",
      cli: "glab",
      authMethod: "GitLab CLI",
      available: true,
      authenticated: true,
      loginCommand: "glab auth login",
      docsUrl: "x",
      notes: "y",
      account: { username: "siomkin" },
    };
    useAccounts.setState({ accounts: [], forgeAuth: [glabStatus] });
    useRepo.setState({
      summary,
      remotes: [remoteInfo("lab", "https://gitlab.com/siomkin/gitlanelab.git")],
    });

    expect(useAccounts.getState().transportAuthForRemote("lab")).toEqual({
      mode: "gitlabGlab",
      provider: "gitlab",
      host: "gitlab.com",
      credentialHost: "gitlab.com",
      username: null,
    });
  });

  it("transportAuthForRemote falls back to the credential helper when glab isn't signed in", () => {
    const glabStatus: ForgeAuthStatus = {
      provider: "gitlab",
      forge: "GitLab",
      cli: "glab",
      authMethod: "GitLab CLI",
      available: true,
      authenticated: false,
      loginCommand: "glab auth login",
      docsUrl: "x",
      notes: "y",
    };
    useAccounts.setState({ accounts: [], forgeAuth: [glabStatus] });
    useRepo.setState({
      summary,
      remotes: [remoteInfo("lab", "https://siomkin@gitlab.com/siomkin/gitlanelab.git")],
    });

    expect(useAccounts.getState().transportAuthForRemote("lab")).toEqual({
      mode: "credentialHelper",
      host: "gitlab.com",
      credentialHost: "gitlab.com",
      username: "siomkin",
    });
  });

  it("reuses an exact non-Azure path-scoped helper marker for a bare remote URL", () => {
    localStorage.setItem(
      "gitlane.forgeCredentials",
      JSON.stringify({
        gitlab: {
          provider: "gitlab",
          credentialHost: "gitlab.com",
          path: "group one/repo.git",
          username: "ada",
          helper: "Git Credential Manager",
          savedAt: 1,
        },
      }),
    );
    useAccounts.setState({ accounts: [], forgeAuth: [] });
    useRepo.setState({
      summary,
      remotes: [remoteInfo("lab", "https://gitlab.com/group%20one/repo.git")],
    });

    expect(useAccounts.getState().transportAuthForRemote("lab")).toEqual({
      mode: "credentialHelper",
      host: "gitlab.com",
      credentialHost: "gitlab.com",
      username: null,
      useHttpPath: true,
    });
  });

  it("does not apply a saved non-Azure path scope to another repository or username", () => {
    localStorage.setItem(
      "gitlane.forgeCredentials",
      JSON.stringify({
        gitlab: {
          provider: "gitlab",
          credentialHost: "gitlab.com",
          path: "group/repo.git",
          username: "ada",
          helper: "Git Credential Manager",
          savedAt: 1,
        },
      }),
    );
    useAccounts.setState({ accounts: [], forgeAuth: [] });

    useRepo.setState({
      summary,
      remotes: [remoteInfo("other", "https://gitlab.com/group/other.git")],
    });
    expect(useAccounts.getState().transportAuthForRemote("other")).toBeNull();

    useRepo.setState({
      summary,
      remotes: [remoteInfo("lab", "https://grace@gitlab.com/group/repo.git")],
    });
    expect(useAccounts.getState().transportAuthForRemote("lab")).toEqual({
      mode: "credentialHelper",
      host: "gitlab.com",
      credentialHost: "gitlab.com",
      username: "grace",
    });
  });

  it("enables Azure path matching even when the remote URL has no username", () => {
    useAccounts.setState({ accounts: [], forgeAuth: [] });
    useRepo.setState({
      summary,
      remotes: [remoteInfo("azure", "https://dev.azure.com/contoso/Project/_git/repo.git")],
    });

    expect(useAccounts.getState().transportAuthForRemote("azure")).toEqual({
      mode: "credentialHelper",
      host: "dev.azure.com",
      credentialHost: "dev.azure.com",
      username: null,
      useHttpPath: true,
    });
  });

  it("transportAuthForRemote requires an exact credential host for custom ports", () => {
    const portAccount: Account = {
      ...account,
      id: "gh:ghe.test:worker",
      host: "ghe.test",
      login: "worker",
      username: "worker",
      ref: { provider: "gh", host: "ghe.test", accountId: "2", login: "worker" },
    };
    useAccounts.setState({ accounts: [portAccount] });
    useRepo.setState({
      summary,
      remotes: [remoteInfo("ghe", "https://worker@ghe.test:8443/owner/repo.git")],
    });

    expect(useAccounts.getState().transportAuthForRemote("ghe")).toEqual({
      mode: "credentialHelper",
      host: "ghe.test",
      credentialHost: "ghe.test:8443",
      username: "worker",
    });

    useAccounts.setState({
      accounts: [
        {
          ...portAccount,
          id: "gh:ghe.test:8443:worker",
          host: "ghe.test:8443",
          ref: { provider: "gh", host: "ghe.test:8443", accountId: "3", login: "worker" },
        },
      ],
    });

    expect(useAccounts.getState().transportAuthForRemote("ghe")).toEqual({
      mode: "githubGh",
      host: "ghe.test",
      credentialHost: "ghe.test:8443",
      username: "worker",
      accountRef: { provider: "gh", host: "ghe.test:8443", accountId: "3", login: "worker" },
    });
  });

  it("setRemoteUsername writes a non-GitHub HTTPS username into the remote URL", async () => {
    const lab = remoteInfo("lab", "https://gitlab.com/group/repo.git");
    useRepo.setState({ summary, remotes: [lab] });
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "list_remotes") return [remoteInfo("lab", "https://ada@gitlab.com/group/repo.git")];
      return emptyIpcPayload(cmd);
    });

    await useAccounts.getState().setRemoteUsername("lab", "ada");

    expect(invokeMock).toHaveBeenCalledWith("set_remote_username", {
      path,
      name: "lab",
      username: "ada",
    });
    expect(identityCmds(invokeMock.mock.calls)).toHaveLength(0);
  });

  it("giteaPr, forgejoPr, and prAccountRef resolve custom-port keychain tokens including SSH + webUrlOverride", () => {
    useAccounts.setState({
      accounts: [],
      providerTokens: {
        "git.example.com:3000\0alice": {
          provider: "gitea",
          credentialHost: "git.example.com:3000",
          login: "alice",
          accountId: "tok-gitea-1",
          savedAt: 100,
        },
        "codeberg.example:3001\0bob": {
          provider: "forgejo",
          credentialHost: "codeberg.example:3001",
          login: "bob",
          accountId: "tok-forgejo-1",
          savedAt: 100,
        },
      },
    });
    useRepo.setState({
      summary,
      forge: {
        hasRemote: true,
        kind: ForgeKind.Gitea,
        forge: "Gitea",
        host: "git.example.com:3000",
        webUrl: "https://git.example.com:3000/alice/acme-api",
      },
      remotes: [
        {
          ...remoteInfo("origin", "ssh://git@git.example.com:2222/alice/acme-api.git"),
          forgeOverride: "gitea",
          webUrlOverride: "https://git.example.com:3000",
        },
      ],
    });

    expect(useAccounts.getState().prAuthFor(ForgeKind.Gitea)).toEqual({
      ready: true,
      label: "@alice",
      awaitsForgeAuth: false,
    });
    expect(useAccounts.getState().prAccountRef()).toEqual({
      provider: "native",
      host: "git.example.com:3000",
      accountId: "tok-gitea-1",
      login: "alice",
    });

    useRepo.setState({
      summary,
      forge: {
        hasRemote: true,
        kind: ForgeKind.Forgejo,
        forge: "Forgejo",
        host: "codeberg.example:3001",
        webUrl: "https://codeberg.example:3001/bob/app",
      },
      remotes: [
        {
          ...remoteInfo("origin", "https://codeberg.example:3001/bob/app.git"),
          forgeOverride: "forgejo",
        },
      ],
    });
    expect(useAccounts.getState().prAuthFor(ForgeKind.Forgejo)).toEqual({
      ready: true,
      label: "@bob",
      awaitsForgeAuth: false,
    });
    expect(useAccounts.getState().prAuthFor(null)).toEqual({
      ready: false,
      label: null,
      awaitsForgeAuth: false,
    });
    expect(useAccounts.getState().prAccountRef()).toEqual({
      provider: "native",
      host: "codeberg.example:3001",
      accountId: "tok-forgejo-1",
      login: "bob",
    });
  });

  it("giteaPr and prAccountRef use backend-resolved authority and matched secondary or split-host remote", () => {
    writeRemoteTokenChoice(path, "gitea", "token:git.example.com:3000\0alice");
    useAccounts.setState({
      accounts: [],
      repoBindingKey: path,
      providerTokens: {
        "git.example.com:3000\0alice": {
          provider: "gitea",
          credentialHost: "git.example.com:3000",
          login: "alice",
          accountId: "tok-alice",
          savedAt: 100,
        },
        "git.example.com:3000\0newest": {
          provider: "gitea",
          credentialHost: "git.example.com:3000",
          login: "newest",
          accountId: "tok-newest",
          savedAt: 200,
        },
      },
    });

    // Unrecognized default remote + recognized secondary Gitea remote:
    // must select the backend-resolved authority and apply the secondary remote's token choice.
    useRepo.setState({
      summary,
      forge: {
        hasRemote: true,
        kind: ForgeKind.Gitea,
        forge: "Gitea",
        host: "git.example.com:3000",
        webUrl: "https://git.example.com:3000/alice/repo",
      },
      remotes: [
        remoteInfo("origin", "https://unrecognized.example/a/b.git", true),
        {
          ...remoteInfo("gitea", "https://git.example.com:3000/alice/repo.git", false),
          forgeOverride: "gitea",
        },
      ],
    });

    expect(useAccounts.getState().prAuthFor(ForgeKind.Gitea)).toEqual({
      ready: true,
      label: "@alice",
      awaitsForgeAuth: false,
    });
    expect(useAccounts.getState().prAccountRef()).toEqual({
      provider: "native",
      host: "git.example.com:3000",
      accountId: "tok-alice",
      login: "alice",
    });

    // Split-host fetch/push default remote: backend resolved the fetch host (`git.example.com:3000`),
    // so PR auth must not look up tokens under the unrelated push host (`mirror.example.net`).
    useRepo.setState({
      summary,
      forge: {
        hasRemote: true,
        kind: ForgeKind.Gitea,
        forge: "Gitea",
        host: "git.example.com:3000",
        webUrl: "https://git.example.com:3000/alice/repo",
      },
      remotes: [
        {
          name: "origin",
          fetchUrl: "https://git.example.com:3000/alice/repo.git",
          pushUrl: "https://mirror.example.net/alice/repo.git",
          isDefault: true,
          forgeOverride: "gitea",
        },
      ],
    });

    expect(useAccounts.getState().prAuthFor(ForgeKind.Gitea)).toEqual({
      ready: true,
      label: "@newest",
      awaitsForgeAuth: false,
    });
    expect(useAccounts.getState().prAccountRef()).toEqual({
      provider: "native",
      host: "git.example.com:3000",
      accountId: "tok-newest",
      login: "newest",
    });
  });

  it("gitlabPr and prAccountRef prefer REST keychain token over glab when webUrlOverride uses HTTP or a subpath", () => {
    const glabStatus: ForgeAuthStatus = {
      provider: "gitlab",
      forge: "GitLab",
      cli: "glab",
      authMethod: "GitLab CLI",
      available: true,
      authenticated: true,
      loginCommand: "glab auth login",
      docsUrl: "x",
      notes: "y",
      account: { username: "glab-user" },
    };
    useAccounts.setState({
      accounts: [],
      forgeAuth: [glabStatus],
      providerTokens: {
        "gitlab.lan:8080\0ada": {
          provider: "gitlab",
          credentialHost: "gitlab.lan:8080",
          login: "ada",
          accountId: "tok-gl-1",
          savedAt: 100,
        },
      },
    });
    useRepo.setState({
      summary,
      forge: {
        hasRemote: true,
        kind: ForgeKind.GitLab,
        forge: "GitLab",
        host: "gitlab.lan:8080",
        webUrl: "http://gitlab.lan:8080/gitlab/org/app",
      },
      remotes: [
        {
          ...remoteInfo("origin", "http://gitlab.lan:8080/gitlab/org/app.git", true),
          forgeOverride: "gitlab",
          webUrlOverride: "http://gitlab.lan:8080/gitlab",
        },
      ],
    });

    // glab cannot target a reverse-proxy subpath / plain HTTP override, so REST token wins.
    expect(useAccounts.getState().prAuthFor(ForgeKind.GitLab)).toEqual({
      ready: true,
      label: "@ada",
      awaitsForgeAuth: true,
    });
    expect(useAccounts.getState().prAccountRef()).toEqual({
      provider: "native",
      host: "gitlab.lan:8080",
      accountId: "tok-gl-1",
      login: "ada",
    });

    // Without a matching keychain token, do not report glab as ready for that override.
    useAccounts.setState({ providerTokens: {} });
    expect(useAccounts.getState().prAuthFor(ForgeKind.GitLab)).toEqual({
      ready: false,
      label: null,
      awaitsForgeAuth: true,
    });
    expect(useAccounts.getState().prAccountRef()).toBeNull();
  });

  it("prAuthFor resolves Cursor Origin readiness and labels via forgeAuth", () => {
    useRepo.setState({
      summary,
      forge: {
        hasRemote: true,
        kind: ForgeKind.CursorOrigin,
        forge: "Cursor Origin",
        host: "origin.cursor.com",
        webUrl: "https://origin.cursor.com/acme/app",
      },
      remotes: [remoteInfo("origin", "https://origin.cursor.com/acme/app.git", true)],
    });
    useAccounts.setState({ forgeAuth: [] });
    expect(useAccounts.getState().prAuthFor(ForgeKind.CursorOrigin)).toEqual({
      ready: false,
      label: null,
      awaitsForgeAuth: true,
    });

    useAccounts.setState({
      forgeAuth: [
        {
          provider: ForgeKind.CursorOrigin,
          forge: "Cursor Origin",
          cli: "origin",
          authMethod: "Origin CLI",
          available: true,
          authenticated: true,
          loginCommand: "origin auth login",
          docsUrl: "x",
          notes: "y",
          account: { username: "ada" },
        },
      ],
    });
    expect(useAccounts.getState().prAuthFor(ForgeKind.CursorOrigin)).toEqual({
      ready: true,
      label: "@ada",
      awaitsForgeAuth: true,
    });
  });
});
