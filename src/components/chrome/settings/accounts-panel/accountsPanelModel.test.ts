import { describe, expect, it } from "vitest";
import type { ForgeAuthStatus, RemoteInfo } from "@/lib/api";
import type { Account, StoredProviderToken } from "@/store/accounts";
import { buildProviderSections } from "./accountsPanelModel";

const account = (over: Partial<Account> = {}): Account => ({
  id: "gh:github.com:1",
  forge: "GitHub",
  provider: "gh",
  host: "github.com",
  accountId: "1",
  login: "alice",
  label: "alice",
  username: "alice",
  name: "Alice",
  email: "alice@example.com",
  color: "#5b8def",
  ref: { provider: "gh", host: "github.com", accountId: "1", login: "alice" },
  active: true,
  healthy: true,
  healthError: "",
  ...over,
});

const gitlab: ForgeAuthStatus = {
  provider: "gitlab",
  forge: "GitLab",
  cli: "glab",
  authMethod: "GitLab CLI",
  available: true,
  authenticated: true,
  account: { username: "alice" },
  loginCommand: "glab auth login",
  docsUrl: "https://example.com",
  notes: "",
};

const token = (provider: StoredProviderToken["provider"], credentialHost: string): StoredProviderToken => ({
  provider,
  credentialHost,
  accountId: "alice",
  login: "alice",
  savedAt: 0,
});

const remote = (url: string, name = "origin"): RemoteInfo => ({
  name,
  fetchUrl: url,
  pushUrl: url,
  isDefault: name === "origin",
});

const build = (over: Partial<Parameters<typeof buildProviderSections>[0]> = {}) =>
  buildProviderSections({ accounts: [], forgeAuth: [], tokens: [], remotes: [], ...over });

describe("buildProviderSections", () => {
  it("omits providers with no connection, including a signed-out CLI", () => {
    expect(build({ forgeAuth: [{ ...gitlab, authenticated: false }] })).toEqual([]);
  });

  it("lists one helper per credential, however many remotes share it", () => {
    const [section] = build({
      remotes: [
        remote("https://alice@bitbucket.org/org/one.git"),
        remote("https://alice@bitbucket.org/org/two.git", "fork"),
        remote("git@bitbucket.org:org/ssh.git", "ssh"),
      ],
    });
    expect(section.provider).toBe("bitbucket");
    expect(section.helpers.map((h) => h.remoteName)).toEqual(["origin"]);
    expect(section.capability).toEqual({ label: "Transport only", tone: "muted" });
  });

  it.each([
    ["gh account", "https://Alice@github.com/org/repo.git", { accounts: [account()] }],
    ["signed-in CLI", "https://Alice@gitlab.com/org/repo.git", { forgeAuth: [gitlab] }],
    ["keychain token", "https://Alice@bitbucket.org/org/repo.git", { tokens: [token("bitbucket", "bitbucket.org")] }],
  ])("hides a helper already covered by a %s", (_name, url, connections) => {
    const [section] = build({ ...connections, remotes: [remote(url)] });
    expect(section.helpers).toEqual([]);
    expect(section.capability?.tone).toBe("pr");
  });

  it("keeps a helper for a different login than the connected account", () => {
    const [section] = build({
      accounts: [account()],
      remotes: [remote("https://bob@github.com/org/repo.git")],
    });
    expect(section.helpers.map((h) => h.login)).toEqual(["bob"]);
  });

  it("warns when the only GitHub account is unhealthy, unless a token serves PRs", () => {
    const accounts = [account({ healthy: false })];
    expect(build({ accounts })[0].capability?.tone).toBe("warn");
    expect(build({ accounts, tokens: [token("github", "github.com")] })[0].capability?.tone).toBe("pr");
  });
});
