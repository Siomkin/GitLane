import { describe, expect, it } from "vitest";
import { ForgeKind } from "@/lib/api";
import type { RepoForge } from "@/lib/api";
import { providerPopoverModel } from "./model";

const forge = (over: Partial<RepoForge> = {}): RepoForge => ({
  hasRemote: true,
  kind: ForgeKind.GitHub,
  forge: "GitHub",
  host: "github.com",
  webUrl: "https://github.com/Siomkin/GitLane",
  ...over,
});

describe("providerPopoverModel", () => {
  it("connected GitHub: repo link header, PRs-on pill, view-PRs primary, github + settings links", () => {
    const m = providerPopoverModel("connected", forge(), 7);
    expect(m.headerForge).toBe(ForgeKind.GitHub);
    expect(m.title).toBe("Siomkin/GitLane");
    expect(m.host).toBe("github.com");
    expect(m.headHref).toBe("https://github.com/Siomkin/GitLane");
    expect(m.capability).toEqual({ label: "PRs on", tone: expect.stringContaining("emerald") });
    expect(m.primary).toMatchObject({ label: "View 7 pull requests", suffix: "→", action: { kind: "view-prs" } });
    expect(m.hostEyebrow).toBe("On github.com");
    expect(m.hostLinks.map((l) => l.href)).toEqual([
      "https://github.com/Siomkin/GitLane/pulls",
      "https://github.com/Siomkin/GitLane/issues",
    ]);
    expect(m.hostLinks[0].label).toBe("Pull requests (7)");
    expect(m.settings?.links.map((l) => l.href)).toEqual([
      "https://github.com/Siomkin/GitLane/settings",
      "https://github.com/Siomkin/GitLane/settings/branches",
      "https://github.com/Siomkin/GitLane/settings/access",
      "https://github.com/Siomkin/GitLane/settings/hooks",
    ]);
  });

  it("singularises the view-PRs primary for one open PR", () => {
    expect(providerPopoverModel("connected", forge(), 1).primary?.label).toBe("View 1 pull request");
  });

  it("drops the count from the view-PRs primary when there are no open PRs", () => {
    expect(providerPopoverModel("connected", forge(), 0).primary?.label).toBe("View pull requests");
  });

  it("needs-auth: sign-in pill + key primary, still links to github sections", () => {
    const m = providerPopoverModel("needs-auth", forge(), 0);
    expect(m.capability?.label).toBe("Sign in");
    expect(m.primary).toMatchObject({ icon: "key", label: "Sign in to GitHub", action: { kind: "sign-in" } });
    expect(m.note).toMatch(/gh account/i);
    expect(m.note).toMatch(/GCM\/helper or SSH/i);
    expect(m.hostEyebrow).toBe("On github.com");
    expect(m.settings).not.toBeNull();
  });

  const gitlab = () =>
    forge({ kind: ForgeKind.GitLab, forge: "GitLab", host: "gitlab.com", webUrl: "https://gitlab.com/siomkin/gitlane" });

  it("connected GitLab: MRs-on pill, view-MRs primary, GitLab /-/ links, no settings (GL-145)", () => {
    const m = providerPopoverModel("connected", gitlab(), 3);
    expect(m.headerForge).toBe(ForgeKind.GitLab);
    expect(m.title).toBe("siomkin/gitlane");
    expect(m.capability).toEqual({ label: "MRs on", tone: expect.stringContaining("emerald") });
    expect(m.primary).toMatchObject({ label: "View 3 merge requests", suffix: "→", action: { kind: "view-prs" } });
    expect(m.hostEyebrow).toBe("On gitlab.com");
    expect(m.hostLinks.map((l) => l.href)).toEqual([
      "https://gitlab.com/siomkin/gitlane/-/merge_requests",
      "https://gitlab.com/siomkin/gitlane/-/issues",
    ]);
    expect(m.hostLinks[0].label).toBe("Merge requests (3)");
    expect(m.settings).toBeNull();
  });

  it("singularises the view-MRs primary for one open MR", () => {
    expect(providerPopoverModel("connected", gitlab(), 1).primary?.label).toBe("View 1 merge request");
  });

  it("needs-auth GitLab: sign-in pill + CLI/GCM/SSH guidance, key primary (GL-145)", () => {
    const m = providerPopoverModel("needs-auth", gitlab(), 0);
    expect(m.headerForge).toBe(ForgeKind.GitLab);
    expect(m.capability?.label).toBe("Sign in");
    expect(m.primary).toMatchObject({ icon: "key", label: "Sign in to GitLab", action: { kind: "sign-in" } });
    expect(m.note).toMatch(/HTTPS username for GCM\/helper/i);
  });

  it("transport-auth GitLab: shows git auth without claiming merge requests are enabled", () => {
    const m = providerPopoverModel("transport-auth", gitlab(), 0);
    expect(m.capability?.label).toBe("Git auth");
    expect(m.primary).toMatchObject({ icon: "external", label: "Open on GitLab", suffix: "↗" });
    expect(m.note).toMatch(/Git fetch and push/i);
    expect(m.note).toMatch(/glab to enable merge requests/i);
    expect(m.note).not.toMatch(/GitLane token/i);
    expect(m.hostEyebrow).toBeNull();
    expect(m.hostLinks).toEqual([]);
  });

  const bitbucket = () =>
    forge({ kind: ForgeKind.Bitbucket, forge: "Bitbucket", host: "bitbucket.org", webUrl: "https://bitbucket.org/team/app" });

  it("connected Bitbucket: PRs-on pill, view-PRs primary, Bitbucket links, no settings (GL-141)", () => {
    const m = providerPopoverModel("connected", bitbucket(), 2);
    expect(m.headerForge).toBe(ForgeKind.Bitbucket);
    expect(m.title).toBe("team/app");
    expect(m.capability).toEqual({ label: "PRs on", tone: expect.stringContaining("emerald") });
    expect(m.primary).toMatchObject({ label: "View 2 pull requests", suffix: "→", action: { kind: "view-prs" } });
    expect(m.hostEyebrow).toBe("On bitbucket.org");
    expect(m.hostLinks.map((l) => l.href)).toEqual([
      "https://bitbucket.org/team/app/pull-requests",
      "https://bitbucket.org/team/app/issues",
    ]);
    expect(m.hostLinks[0].label).toBe("Pull requests (2)");
    expect(m.settings).toBeNull();
  });

  it("needs-auth Bitbucket: sign-in pill + GCM/SSH guidance, key primary (GL-141)", () => {
    const m = providerPopoverModel("needs-auth", bitbucket(), 0);
    expect(m.headerForge).toBe(ForgeKind.Bitbucket);
    expect(m.capability?.label).toBe("Set up auth");
    expect(m.primary).toMatchObject({ icon: "key", label: "Set up Bitbucket auth", action: { kind: "sign-in" } });
    expect(m.note).toMatch(/HTTPS username for GCM\/helper/i);
  });

  it("transport-auth Bitbucket: shows git auth without asking for PR sign-in", () => {
    const m = providerPopoverModel("transport-auth", bitbucket(), 0);
    expect(m.headerForge).toBe(ForgeKind.Bitbucket);
    expect(m.capability?.label).toBe("Git auth");
    expect(m.primary).toMatchObject({ icon: "external", label: "Open on Bitbucket", suffix: "↗" });
    expect(m.note).toMatch(/Bitbucket pull requests are not enabled by GCM credentials alone/i);
    expect(m.hostEyebrow).toBeNull();
    expect(m.hostLinks).toEqual([]);
  });

  const origin = () =>
    forge({
      kind: ForgeKind.CursorOrigin,
      forge: "Cursor Origin",
      host: "origin.cursor.com",
      webUrl: "https://cursor.com/codebase/team/app",
    });

  it("connected Origin: Cursor brand icon, PRs-on pill, view-PRs primary", () => {
    const m = providerPopoverModel("connected", origin(), 3);
    expect(m.headerForge).toBe(ForgeKind.CursorOrigin);
    expect(m.title).toBe("codebase/team/app");
    expect(m.capability).toEqual({ label: "PRs on", tone: expect.stringContaining("emerald") });
    expect(m.primary).toMatchObject({ label: "View 3 pull requests", suffix: "→", action: { kind: "view-prs" } });
    expect(m.hostEyebrow).toBe("On origin.cursor.com");
    expect(m.hostLinks.map((l) => l.href)).toEqual(["https://cursor.com/codebase/team/app"]);
  });

  it("needs-auth Origin: Cursor brand icon, sign-in primary", () => {
    const m = providerPopoverModel("needs-auth", origin(), 0);
    expect(m.headerForge).toBe(ForgeKind.CursorOrigin);
    expect(m.primary).toMatchObject({ icon: "key", label: "Sign in to Cursor Origin", action: { kind: "sign-in" } });
  });

  it("connected non-PR forge (Azure): no-PRs shape, open-on-forge primary, no link sections", () => {
    const m = providerPopoverModel(
      "connected",
      forge({ kind: ForgeKind.AzureDevOps, forge: "Azure DevOps", host: "dev.azure.com", webUrl: "https://dev.azure.com/org/proj" }),
      0,
    );
    expect(m.capability?.label).toBe("No PRs");
    expect(m.note).toMatch(/aren't available for Azure DevOps remotes/);
    expect(m.primary).toMatchObject({ icon: "external", label: "Open on Azure DevOps", suffix: "↗" });
    expect(m.hostEyebrow).toBeNull();
    expect(m.settings).toBeNull();
  });

  it("unsupported host: generic cloud icon, no-PRs shape", () => {
    const m = providerPopoverModel(
      "unsupported",
      forge({ kind: null, forge: null, host: "git.internal.example", webUrl: "https://git.internal.example/team/app" }),
      0,
    );
    expect(m.headerForge).toBeNull();
    expect(m.headerIcon).toBe("cloud");
    expect(m.headHref).toBe("https://git.internal.example/team/app");
    expect(m.note).toMatch(/aren't available for git.internal.example remotes/);
    expect(m.primary?.action).toEqual({ kind: "open-url", url: "https://git.internal.example/team/app" });
  });

  it("forge with no web URL drops the primary button (nothing external to open)", () => {
    const m = providerPopoverModel("unsupported", forge({ kind: null, forge: null, host: "scm.example", webUrl: null }), 0);
    expect(m.headHref).toBeNull();
    expect(m.primary).toBeNull();
  });

  it("missing: static header, add-remote primary, no capability pill", () => {
    const m = providerPopoverModel("missing", forge({ hasRemote: false, kind: null, forge: null, host: null, webUrl: null }), 0);
    expect(m.headerIcon).toBe("cloudOff");
    expect(m.headHref).toBeNull();
    expect(m.capability).toBeNull();
    expect(m.primary).toMatchObject({ icon: "plus", label: "Add a remote…", action: { kind: "add-remote" } });
  });

  it("error: static rose header, set-up-gh primary linking to cli.github.com", () => {
    const m = providerPopoverModel("error", forge(), 0);
    expect(m.headerIcon).toBe("warning");
    expect(m.title).toBe("GitHub CLI unavailable");
    expect(m.headHref).toBeNull();
    expect(m.capability?.label).toBe("Error");
    expect(m.primary).toMatchObject({ label: "Set up gh", action: { kind: "open-url", url: "https://cli.github.com" } });
  });

  it("error: surfaces the real failure reason as the subtitle (strips an 'Error:' prefix)", () => {
    const m = providerPopoverModel("error", forge(), 0, "Error: gh version 2.40 is below the 2.95 baseline");
    expect(m.host).toBe("gh version 2.40 is below the 2.95 baseline");
  });

  it("error: falls back to a generic subtitle when no detail is given", () => {
    expect(providerPopoverModel("error", forge(), 0).host).toBe("Provider unavailable");
  });

  const gitea = () =>
    forge({
      kind: ForgeKind.Gitea,
      forge: "Gitea",
      host: "git.example.com:3000",
      webUrl: "https://git.example.com:3000/alice/acme-api",
    });

  it("connected Gitea: preserves custom port in host, eyebrow, and /pulls /issues /settings links", () => {
    const m = providerPopoverModel("connected", gitea(), 4);
    expect(m.headerForge).toBe(ForgeKind.Gitea);
    expect(m.title).toBe("alice/acme-api");
    expect(m.host).toBe("git.example.com:3000");
    expect(m.headHref).toBe("https://git.example.com:3000/alice/acme-api");
    expect(m.capability).toEqual({ label: "PRs on", tone: expect.stringContaining("emerald") });
    expect(m.primary).toMatchObject({ label: "View 4 pull requests", suffix: "→", action: { kind: "view-prs" } });
    expect(m.hostEyebrow).toBe("On git.example.com:3000");
    expect(m.hostLinks.map((l) => l.href)).toEqual([
      "https://git.example.com:3000/alice/acme-api/pulls",
      "https://git.example.com:3000/alice/acme-api/issues",
    ]);
    expect(m.settings?.links.map((l) => l.href)).toEqual([
      "https://git.example.com:3000/alice/acme-api/settings",
    ]);
  });

  it("needs-auth and transport-auth Gitea/Forgejo offer sign-in action", () => {
    const needs = providerPopoverModel("needs-auth", gitea(), 0);
    expect(needs.capability?.label).toBe("Add token");
    expect(needs.primary).toMatchObject({ icon: "key", label: "Add Gitea token", action: { kind: "sign-in" } });

    const transport = providerPopoverModel("transport-auth", gitea(), 0);
    expect(transport.capability?.label).toBe("Git auth");
    expect(transport.primary).toMatchObject({ icon: "key", action: { kind: "sign-in" } });

    const forgejo = forge({
      kind: ForgeKind.Forgejo,
      forge: "Forgejo",
      host: "codeberg.org",
      webUrl: "https://codeberg.org/alice/acme-api",
    });
    expect(providerPopoverModel("needs-auth", forgejo, 0).primary).toMatchObject({
      icon: "key",
      label: "Add Forgejo token",
      action: { kind: "sign-in" },
    });
    const forgejoPorted = providerPopoverModel(
      "connected",
      forge({
        kind: ForgeKind.Forgejo,
        forge: "Forgejo",
        host: "git.example.com",
        webUrl: "https://git.example.com:3001/alice/acme-api",
      }),
      1,
    );
    expect(forgejoPorted.host).toBe("git.example.com:3001");
    expect(forgejoPorted.hostLinks.map((l) => l.href)).toEqual([
      "https://git.example.com:3001/alice/acme-api/pulls",
      "https://git.example.com:3001/alice/acme-api/issues",
    ]);
    expect(forgejoPorted.settings?.links.map((l) => l.href)).toEqual([
      "https://git.example.com:3001/alice/acme-api/settings",
    ]);

    const noHostForge = providerPopoverModel(
      "connected",
      forge({
        kind: ForgeKind.Gitea,
        forge: "Gitea",
        host: null,
        webUrl: "https://git.example.com:3002/alice/acme-api",
      }),
      0,
    );
    expect(noHostForge.host).toBe("git.example.com:3002");
  });
});
