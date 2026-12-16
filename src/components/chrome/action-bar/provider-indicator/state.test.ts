import { describe, expect, it } from "vitest";
import { ForgeKind } from "@/lib/api";
import type { RepoForge } from "@/lib/api";
import { deriveProviderState } from "./state";
import type { ProviderAuthCtx } from "./state";

const forge = (over: Partial<RepoForge>): RepoForge => ({
  hasRemote: true,
  kind: ForgeKind.GitHub,
  forge: "GitHub",
  host: "github.com",
  webUrl: "https://github.com/owner/repo",
  ...over,
});

const ctx = (over: Partial<ProviderAuthCtx> = {}): ProviderAuthCtx => ({
  accounts: [],
  accountsError: null,
  accountsLoading: false,
  repoAccountRef: null,
  prAuthReady: false,
  awaitsForgeAuth: false,
  transportConfigured: false,
  forgeAuthSettled: true,
  ...over,
});

describe("deriveProviderState", () => {
  it("reports missing when there is no remote", () => {
    expect(deriveProviderState(forge({ hasRemote: false, kind: null }), ctx())).toBe("missing");
  });

  it("reports connected for a non-PR forge (repo link works, no PR surface)", () => {
    expect(
      deriveProviderState(forge({ kind: ForgeKind.AzureDevOps, forge: "Azure DevOps" }), ctx()),
    ).toBe("connected");
  });

  it("reports GitLab connected when MRs can be fetched, transport-auth when only git auth is configured, else needs-auth (GL-145)", () => {
    const gitlab = forge({ kind: ForgeKind.GitLab, forge: "GitLab", host: "gitlab.com" });
    expect(deriveProviderState(gitlab, ctx({ prAuthReady: true, awaitsForgeAuth: true }))).toBe("connected");
    expect(deriveProviderState(gitlab, ctx({ prAuthReady: false, awaitsForgeAuth: true, transportConfigured: true }))).toBe("transport-auth");
    expect(deriveProviderState(gitlab, ctx({ prAuthReady: false, awaitsForgeAuth: true }))).toBe("needs-auth");
  });

  it("reports Bitbucket connected when PRs can be fetched, transport-auth when only git auth is configured, else needs-auth (GL-141)", () => {
    const bitbucket = forge({ kind: ForgeKind.Bitbucket, forge: "Bitbucket", host: "bitbucket.org" });
    expect(deriveProviderState(bitbucket, ctx({ prAuthReady: true }))).toBe("connected");
    expect(deriveProviderState(bitbucket, ctx({ prAuthReady: false, transportConfigured: true }))).toBe("transport-auth");
    expect(deriveProviderState(bitbucket, ctx({ prAuthReady: false }))).toBe("needs-auth");
  });

  it("reports unsupported only for a remote on an unrecognised host", () => {
    expect(
      deriveProviderState(forge({ kind: null, forge: null, host: "git.internal.example" }), ctx()),
    ).toBe("unsupported");
  });

  it("reports error when the accounts probe failed (gh missing)", () => {
    expect(deriveProviderState(forge({}), ctx({ accountsError: "gh: not found" }))).toBe("error");
  });

  it("keeps GitHub account probe errors visible even when transport auth is configured", () => {
    expect(
      deriveProviderState(forge({}), ctx({ accountsError: "gh: not found", transportConfigured: true })),
    ).toBe("error");
  });

  it("reports needs-auth for a GitHub remote with no matching account", () => {
    expect(deriveProviderState(forge({}), ctx())).toBe("needs-auth");
  });

  it("reports transport-auth for a GitHub remote with GCM/SSH but no gh account", () => {
    expect(deriveProviderState(forge({}), ctx({ transportConfigured: true }))).toBe("transport-auth");
  });

  it("reports connected when an account matches the host", () => {
    expect(
      deriveProviderState(forge({}), ctx({ accounts: [{ host: "github.com" }] })),
    ).toBe("connected");
  });

  it("reports connected when the repo is bound to a matching account", () => {
    expect(
      deriveProviderState(forge({}), ctx({ repoAccountRef: { host: "github.com" } })),
    ).toBe("connected");
  });

  it("stays optimistic (connected) while accounts are still loading", () => {
    expect(deriveProviderState(forge({}), ctx({ accountsLoading: true }))).toBe("connected");
  });

  it("reports Origin connected when the CLI session is ready, transport-auth when only git auth is configured, else needs-auth", () => {
    const origin = forge({ kind: ForgeKind.CursorOrigin, forge: "Cursor Origin", host: "origin.cursor.com" });
    expect(deriveProviderState(origin, ctx({ prAuthReady: true, awaitsForgeAuth: true }))).toBe("connected");
    expect(deriveProviderState(origin, ctx({ prAuthReady: false, awaitsForgeAuth: true, transportConfigured: true }))).toBe("transport-auth");
    expect(deriveProviderState(origin, ctx({ prAuthReady: false, awaitsForgeAuth: true }))).toBe("needs-auth");
  });

  it("stays optimistic for Origin and GitLab until the forge CLI probe has settled", () => {
    const origin = forge({ kind: ForgeKind.CursorOrigin, forge: "Cursor Origin", host: "origin.cursor.com" });
    const gitlab = forge({ kind: ForgeKind.GitLab, forge: "GitLab", host: "gitlab.com" });
    expect(deriveProviderState(origin, ctx({ awaitsForgeAuth: true, forgeAuthSettled: false }))).toBe("connected");
    expect(deriveProviderState(gitlab, ctx({ awaitsForgeAuth: true, forgeAuthSettled: false }))).toBe("connected");
  });

  it("reports Gitea and Forgejo connected when a keychain token is ready, transport-auth when only git auth exists, else needs-auth", () => {
    const gitea = forge({ kind: ForgeKind.Gitea, forge: "Gitea", host: "git.example.com:3000" });
    expect(deriveProviderState(gitea, ctx({ prAuthReady: true }))).toBe("connected");
    expect(deriveProviderState(gitea, ctx({ prAuthReady: false, transportConfigured: true }))).toBe("transport-auth");
    expect(deriveProviderState(gitea, ctx({ prAuthReady: false }))).toBe("needs-auth");

    const forgejo = forge({ kind: ForgeKind.Forgejo, forge: "Forgejo", host: "codeberg.org" });
    expect(deriveProviderState(forgejo, ctx({ prAuthReady: true }))).toBe("connected");
    expect(deriveProviderState(forgejo, ctx({ prAuthReady: false, transportConfigured: true }))).toBe("transport-auth");
    expect(deriveProviderState(forgejo, ctx({ prAuthReady: false }))).toBe("needs-auth");
  });

  it("matches portless gh accounts against ported GHES forge hosts", () => {
    const ghes = forge({ host: "ghe.corp:8443", webUrl: "https://ghe.corp:8443/team/app" });
    expect(deriveProviderState(ghes, ctx({ accounts: [{ host: "ghe.corp" }] }))).toBe("connected");
    expect(deriveProviderState(ghes, ctx({ accounts: [{ host: "ghe.corp:9443" }] }))).toBe("needs-auth");
  });
});
