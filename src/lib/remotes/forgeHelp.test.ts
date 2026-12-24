import { describe, it, expect } from "vitest";
import type { ForgeCapabilities, RepoForge } from "@/lib/api";
import { applyLocale } from "@/lib/i18n";
import {
  DEFAULT_CREDENTIAL_HOST,
  tokenHelp,
  defaultsToProviderTokenForPullRequests,
  defaultTransportUsername,
  canCreatePullRequests,
  isForgeAuthProvider,
  prCapabilities,
  pullRequestLabel,
  remotePullRequestsUnavailable,
  sshKeyHelp,
  supportsForgeCliSignOut,
  supportsForgeWhoami,
  supportsProviderTokenAuth,
  supportsPullRequests,
  supportsPullRequestsViaForgeAuth,
} from "./forgeHelp";

describe("defaultTransportUsername", () => {
  it("matches the token type the creation link issues (Bitbucket API tokens)", () => {
    expect(defaultTransportUsername("bitbucket")).toBe("x-bitbucket-api-token-auth");
  });

  it("has nothing to prefill where the user's own handle is expected", () => {
    expect(defaultTransportUsername("gitlab")).toBeNull();
    expect(defaultTransportUsername("github")).toBeNull();
    expect(defaultTransportUsername("gitea")).toBeNull();
  });
});

describe("sshKeyHelp", () => {
  it("links the add-key page per provider, host-aware for GitLab", () => {
    expect(sshKeyHelp("github", "github.com").addUrl).toBe("https://github.com/settings/ssh/new");
    expect(sshKeyHelp("gitlab", "git.corp.io").addUrl).toBe("https://git.corp.io/-/user_settings/ssh_keys");
    expect(sshKeyHelp("bitbucket", "bitbucket.org").addUrl).toContain("bitbucket.org/account/settings/ssh-keys");
  });

  it("degrades to docs-only or nothing where no stable page exists", () => {
    expect(sshKeyHelp("azure-devops", "dev.azure.com").addUrl).toBeNull();
    expect(sshKeyHelp("azure-devops", "dev.azure.com").docsUrl).not.toBeNull();
    expect(sshKeyHelp("gitea", "git.example.com:3000").addUrl).toBe(
      "https://git.example.com:3000/user/settings/keys",
    );
    expect(sshKeyHelp("forgejo", "codeberg.org").addUrl).toBe("https://codeberg.org/user/settings/keys");
    expect(sshKeyHelp("gitea", "").addUrl).toBeNull();
  });
});

describe("DEFAULT_CREDENTIAL_HOST", () => {
  it("covers the hosted forges GitLane offers token entry for", () => {
    expect(DEFAULT_CREDENTIAL_HOST.github).toBe("github.com");
    expect(DEFAULT_CREDENTIAL_HOST.gitlab).toBe("gitlab.com");
    expect(DEFAULT_CREDENTIAL_HOST.bitbucket).toBe("bitbucket.org");
    expect(DEFAULT_CREDENTIAL_HOST["azure-devops"]).toBe("dev.azure.com");
  });
});

describe("provider capabilities", () => {
  it("centralizes the non-GitHub forge provider set", () => {
    expect(isForgeAuthProvider("gitlab")).toBe(true);
    expect(isForgeAuthProvider("bitbucket")).toBe(true);
    expect(isForgeAuthProvider("azure-devops")).toBe(true);
    expect(isForgeAuthProvider("gitea")).toBe(true);
    expect(isForgeAuthProvider("forgejo")).toBe(true);
    expect(isForgeAuthProvider("github")).toBe(false);
  });

  it("centralizes which providers support PR workflows", () => {
    expect(supportsPullRequests("github")).toBe(true);
    expect(supportsPullRequests("gitlab")).toBe(true);
    expect(supportsPullRequests("bitbucket")).toBe(true);
    expect(supportsPullRequests("gitea")).toBe(true);
    expect(supportsPullRequests("forgejo")).toBe(true);
    expect(supportsPullRequests("cursor-origin")).toBe(true);
    expect(supportsPullRequests("azure-devops")).toBe(false);
  });

  it("gates an open repository on the capabilities its backend adapter declares", () => {
    const caps: ForgeCapabilities = {
      create: true,
      mergeMethods: ["merge", "squash"],
      stateActions: [],
      deleteBranch: true,
      stacks: false,
    };
    const forge = (over: Partial<RepoForge>): RepoForge => ({
      hasRemote: true,
      kind: "cursor-origin",
      forge: "Cursor Origin",
      host: "origin.cursor.com",
      webUrl: null,
      ...over,
    });
    expect(prCapabilities(forge({ capabilities: caps }))).toBe(caps);
    expect(canCreatePullRequests(forge({ capabilities: caps }))).toBe(true);
    // A non-PR forge (or no remote) carries no record: no pull requests.
    expect(canCreatePullRequests(forge({ kind: "azure-devops", capabilities: null }))).toBe(false);
    // Still detecting: counts as capable so the action does not flicker away.
    expect(canCreatePullRequests(null)).toBe(true);
    expect(prCapabilities(undefined)?.mergeMethods).toContain("rebase");
  });

  it("centralizes provider-specific PR wording and auth readiness", () => {
    expect(pullRequestLabel("gitlab")).toBe("Merge requests");
    expect(pullRequestLabel("bitbucket")).toBe("Pull requests");

    expect(supportsPullRequestsViaForgeAuth("gitlab")).toBe(true);
    expect(supportsPullRequestsViaForgeAuth("bitbucket")).toBe(false);
    expect(supportsPullRequestsViaForgeAuth("azure-devops")).toBe(false);
  });

  it("centralizes providers with account whoami and CLI sign-out support", () => {
    expect(supportsForgeWhoami("gitlab")).toBe(true);
    expect(supportsForgeWhoami("azure-devops")).toBe(true);
    expect(supportsForgeWhoami("bitbucket")).toBe(false);

    expect(supportsForgeCliSignOut("gitlab")).toBe(true);
    expect(supportsForgeCliSignOut("azure-devops")).toBe(true);
    expect(supportsForgeCliSignOut("bitbucket")).toBe(false);
  });

  it("centralizes which non-GitHub providers can use GitLane keychain tokens", () => {
    expect(supportsProviderTokenAuth("gitlab")).toBe(true);
    expect(supportsProviderTokenAuth("bitbucket")).toBe(true);
    expect(supportsProviderTokenAuth("gitea")).toBe(true);
    expect(supportsProviderTokenAuth("forgejo")).toBe(true);
    expect(supportsProviderTokenAuth("github")).toBe(false);
    expect(supportsProviderTokenAuth("azure-devops")).toBe(false);
  });

  it("centralizes which provider-token flows default to PR storage", () => {
    expect(defaultsToProviderTokenForPullRequests("bitbucket")).toBe(true);
    expect(defaultsToProviderTokenForPullRequests("gitea")).toBe(true);
    expect(defaultsToProviderTokenForPullRequests("forgejo")).toBe(true);
    expect(defaultsToProviderTokenForPullRequests("gitlab")).toBe(false);
    expect(defaultsToProviderTokenForPullRequests("github")).toBe(false);
  });

  it("links GitHub's token page on the remote's own host", () => {
    expect(tokenHelp("github", "github.com").createUrl).toBe("https://github.com/settings/tokens");
    expect(tokenHelp("github", "ghe.corp.example").createUrl).toBe("https://ghe.corp.example/settings/tokens");
    expect(tokenHelp("bitbucket", "bitbucket.org").createUrl).toBeNull();
  });

  it("links GitLab's personal access tokens page on a self-managed host too", () => {
    expect(tokenHelp("gitlab", "gitlab.com").createUrl).toBe("https://gitlab.com/-/user_settings/personal_access_tokens");
    expect(tokenHelp("gitlab", "git.corp.example").createUrl).toBe(
      "https://git.corp.example/-/user_settings/personal_access_tokens",
    );
    expect(tokenHelp("gitlab", "").createUrl).toBe("https://gitlab.com/-/user_settings/personal_access_tokens");
  });

  it("links the fine-grained and classic token forms on an Enterprise Server host", () => {
    const help = tokenHelp("github", "github.corp.example");
    expect(help.fineGrainedUrl).toBe("https://github.corp.example/settings/personal-access-tokens/new");
    expect(help.classicUrl).toBe("https://github.corp.example/settings/tokens/new?scopes=repo&description=GitLane");
    expect(tokenHelp("github", "").fineGrainedUrl).toBe("https://github.com/settings/personal-access-tokens/new");
    expect(tokenHelp("gitea", "git.example.com:3000").createUrl).toBe(
      "https://git.example.com:3000/user/settings/applications",
    );
    expect(tokenHelp("forgejo", "http://code.lan:3000/git").createUrl).toBe(
      "http://code.lan:3000/git/user/settings/applications",
    );
    expect(tokenHelp("gitea", "")).toEqual({ createUrl: null, fineGrainedUrl: null, classicUrl: null });
    expect(sshKeyHelp("github", "github.corp.example").addUrl).toBe("https://github.corp.example/settings/ssh/new");
  });

  it("localizes pull request labels and remote unavailability in zh-CN", async () => {
    const bitbucketForge: RepoForge = {
      hasRemote: true,
      kind: "bitbucket",
      forge: "Bitbucket",
      host: "bitbucket.org",
      webUrl: null,
    };
    expect(remotePullRequestsUnavailable(bitbucketForge)).toBe(
      "Bitbucket pull requests are unavailable for remote repositories",
    );
    expect(
      remotePullRequestsUnavailable({
        hasRemote: true,
        kind: "gitea",
        forge: "Gitea",
        host: "git.example.com:3000",
        webUrl: "https://git.example.com:3000/alice/acme",
      }),
    ).toBe("Gitea pull requests are unavailable for remote repositories");

    await applyLocale("zh-CN");
    expect(pullRequestLabel("gitlab")).toBe("Merge Request");
    expect(pullRequestLabel("bitbucket")).toBe("Pull Request");
    expect(remotePullRequestsUnavailable(bitbucketForge)).toBe("远程仓库暂不支持 Bitbucket Pull Request");
  });
});
