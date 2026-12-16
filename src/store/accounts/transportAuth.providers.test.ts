import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForgeKind, type ForgeAuthStatus, type RepoSummary } from "@/lib/api";
import { emptyIpcInvoke } from "@/test/ipcFixtures";
import { useRepo } from "@/store/repo";
import { useAccounts } from "@/store/accounts";
import { selectPrProviderToken } from "@/store/accounts/prTokenSelection";
import {
  providerTokenKey,
  writeRemoteTokenChoice,
  type StoredProviderToken,
} from "@/store/accountsStorage";
import { useNotifications } from "@/store/notifications";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const path = "repo-under-test";
const summary: RepoSummary = {
  path,
  workdir: path,
  headBranch: "main",
  headOid: "abc",
  detached: false,
  unborn: false,
  isWorktree: false,
};

const remoteInfo = (name: string, url: string, isDefault = false) => ({
  name,
  fetchUrl: url,
  pushUrl: url,
  isDefault,
});

beforeEach(() => {
  localStorage.clear();
  invokeMock.mockReset();
  invokeMock.mockImplementation(emptyIpcInvoke);
  useRepo.setState({ summary, remotes: [], forge: null });
  useNotifications.setState({ toasts: [] });
  useAccounts.setState({
    accounts: [],
    forgeAuth: [],
    providerTokens: {},
    repoAccountId: null,
    repoRemoteAccountIds: {},
    repoBindingKey: null,
    repoAccountRef: null,
    repoIdentity: null,
  });
});

describe("provider-specific PR transport auth", () => {
  it("giteaPr, forgejoPr, and prAccountRef resolve custom-port keychain tokens including SSH + webUrlOverride", () => {
    useAccounts.setState({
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

  it("prefers the remote URL username for Gitea PR tokens and resolves SSH multi-port ambiguity via webUrlOverride", () => {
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
          ...remoteInfo("origin", "https://alice@git.example.com:3000/alice/repo.git", true),
          forgeOverride: "gitea",
        },
      ],
    });
    useAccounts.setState({
      providerTokens: {
        [providerTokenKey("git.example.com:3000", "alice")]: {
          provider: "gitea",
          credentialHost: "git.example.com:3000",
          accountId: "alice",
          login: "alice",
          savedAt: 100,
        },
        [providerTokenKey("git.example.com:3000", "bob")]: {
          provider: "gitea",
          credentialHost: "git.example.com:3000",
          accountId: "bob",
          login: "bob",
          savedAt: 200,
        },
      },
    });
    expect(useAccounts.getState().prAccountRef()).toEqual({
      provider: "native",
      host: "git.example.com:3000",
      accountId: "alice",
      login: "alice",
    });

    // SSH Gitea remote without webUrlOverride matches a same-host ported token
    // when all candidate tokens share a single API authority.
    useRepo.setState({
      summary,
      forge: {
        hasRemote: true,
        kind: ForgeKind.Gitea,
        forge: "Gitea",
        host: "git.example.com",
        webUrl: "https://git.example.com/alice/repo",
      },
      remotes: [
        {
          ...remoteInfo("origin", "ssh://git@git.example.com:2222/alice/repo.git", true),
          forgeOverride: "gitea",
        },
      ],
    });
    expect(useAccounts.getState().prAccountRef()).toEqual({
      provider: "native",
      host: "git.example.com:3000",
      accountId: "bob",
      login: "bob",
    });
    expect(useAccounts.getState().prAuthFor(ForgeKind.Gitea)).toEqual({
      ready: true,
      label: "@bob",
      awaitsForgeAuth: false,
    });

    // When tokens exist for multiple distinct ports on the same SSH host, do not
    // guess — require an explicit Web URL override in Repository → Remotes.
    useAccounts.setState({
      providerTokens: {
        ...useAccounts.getState().providerTokens,
        [providerTokenKey("git.example.com:4000", "carol")]: {
          provider: "gitea",
          credentialHost: "git.example.com:4000",
          accountId: "carol",
          login: "carol",
          savedAt: 300,
        },
      },
    });
    expect(useAccounts.getState().prAccountRef()).toBeNull();
    expect(useAccounts.getState().prAuthFor(ForgeKind.Gitea)).toEqual({
      ready: false,
      label: null,
      awaitsForgeAuth: false,
    });

    // Setting Web URL override (the supported SSH configuration path) pins the
    // exact authority and resolves cleanly to the matching token.
    useRepo.setState({
      summary,
      forge: {
        hasRemote: true,
        kind: ForgeKind.Gitea,
        forge: "Gitea",
        host: "git.example.com:4000",
        webUrl: "https://git.example.com:4000/alice/repo",
      },
      remotes: [
        {
          ...remoteInfo("origin", "ssh://git@git.example.com:2222/alice/repo.git", true),
          forgeOverride: "gitea",
          webUrlOverride: "https://git.example.com:4000",
        },
      ],
    });
    expect(useAccounts.getState().prAccountRef()).toEqual({
      provider: "native",
      host: "git.example.com:4000",
      accountId: "carol",
      login: "carol",
    });
    expect(useAccounts.getState().prAuthFor(ForgeKind.Gitea)).toEqual({
      ready: true,
      label: "@carol",
      awaitsForgeAuth: false,
    });
  });

  it("selectPrProviderToken ranks same-authority tokens via shared ranking and honors explicit saved choices", () => {
    const oauthKey = providerTokenKey("git.example.com:3000", "oauth-user");
    const patKey = providerTokenKey("git.example.com:3000", "pat-user");
    const port4000Key = providerTokenKey("git.example.com:4000", "carol");
    const tokens: Record<string, StoredProviderToken> = {
      [oauthKey]: {
        provider: "gitea",
        credentialHost: "git.example.com:3000",
        accountId: "oauth-user",
        login: "oauth-user",
        transportUsername: "oauth2",
        savedAt: 50,
      },
      [patKey]: {
        provider: "gitea",
        credentialHost: "git.example.com:3000",
        accountId: "pat-user",
        login: "pat-user",
        savedAt: 500,
      },
    };
    const sshHosts = {
      host: "git.example.com",
      credentialHost: "git.example.com",
      user: null,
      remote: "origin",
      webRoot: "https://git.example.com",
      requiresRestApi: false,
      allowPortFallback: true,
    };

    // Single authority on :3000 → prefers transportUsername (OAuth) over newer PAT.
    expect(selectPrProviderToken(tokens, sshHosts, "gitea")?.login).toBe("oauth-user");

    // Multiple authorities (:3000 and :4000) → refuses automatic fallback,
    // while still honoring an explicit chosenKey if one is present.
    const multiPortTokens: Record<string, StoredProviderToken> = {
      ...tokens,
      [port4000Key]: {
        provider: "gitea",
        credentialHost: "git.example.com:4000",
        accountId: "carol",
        login: "carol",
        savedAt: 600,
      },
    };
    expect(selectPrProviderToken(multiPortTokens, sshHosts, "gitea")).toBeUndefined();
    expect(selectPrProviderToken(multiPortTokens, sshHosts, "gitea", port4000Key)?.login).toBe(
      "carol",
    );
  });
});
