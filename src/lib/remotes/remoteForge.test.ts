import { describe, expect, it } from "vitest";
import { webOriginForHost } from "./forgeHelp";
import {
  authoritiesMatch,
  authorityFromHttpUrl,
  effectiveRemoteInfo,
  giteaProbeRoot,
  normalizeCredentialHost,
  remoteProviderFromOverride,
  splitAuthority,
  validateWebUrlOverride,
} from "./remoteForge";

describe("remoteForge", () => {
  it("maps valid forge overrides and ignores unknown keys", () => {
    expect(remoteProviderFromOverride("gitea")).toBe("gitea");
    expect(remoteProviderFromOverride("Forgejo")).toBe("forgejo");
    expect(remoteProviderFromOverride("azure-devops")).toBe("azure");
    expect(remoteProviderFromOverride("other")).toBeNull();
    expect(remoteProviderFromOverride("")).toBeNull();
    expect(remoteProviderFromOverride(null)).toBeNull();
  });

  it("validates HTTP(S) web URL overrides with ports and subpaths and rejects unsafe inputs", () => {
    expect(validateWebUrlOverride("")).toEqual({ ok: true, normalized: null });
    expect(validateWebUrlOverride("HTTPS://Git.Example.COM:3000/")).toEqual({
      ok: true,
      normalized: "https://git.example.com:3000",
    });
    expect(validateWebUrlOverride("http://git.lan:3000/git/")).toEqual({
      ok: true,
      normalized: "http://git.lan:3000/git",
    });
    expect(validateWebUrlOverride("ssh://git.example.com:2222")).toEqual({
      ok: false,
      errorKey: "scheme",
    });
    expect(validateWebUrlOverride("https://user:pass@git.example.com:3000")).toEqual({
      ok: false,
      errorKey: "credentials",
    });
    expect(validateWebUrlOverride("https://git.example.com:3000?a=1")).toEqual({
      ok: false,
      errorKey: "queryOrFragment",
    });
    expect(validateWebUrlOverride("https://git.example.com/../../etc")).toEqual({
      ok: false,
      errorKey: "invalid",
    });
  });

  it("computes effective remote info combining URL parsing with .git/config overrides", () => {
    const sshWithOverride = effectiveRemoteInfo({
      fetchUrl: "ssh://git@git.example.com:2222/alice/acme.git",
      pushUrl: "ssh://git@git.example.com:2222/alice/acme.git",
      forgeOverride: "gitea",
      webUrlOverride: "https://git.example.com:3000",
    });
    expect(sshWithOverride.provider).toBe("gitea");
    expect(sshWithOverride.isForgeOverridden).toBe(true);
    expect(sshWithOverride.displayHost).toBe("git.example.com:3000");
    expect(sshWithOverride.credentialHost).toBe("git.example.com:2222");
    expect(sshWithOverride.webRoot).toBe("https://git.example.com:3000");

    // HTTPS remote whose Web URL override uses a different host/port keeps the
    // git transport URL's own credentialHost for account pickers and transport.
    const splitHttps = effectiveRemoteInfo({
      fetchUrl: "https://git.internal:8443/alice/acme.git",
      pushUrl: "https://git.internal:8443/alice/acme.git",
      forgeOverride: "gitea",
      webUrlOverride: "https://git.example.com:3000",
    });
    expect(splitHttps.displayHost).toBe("git.example.com:3000");
    expect(splitHttps.credentialHost).toBe("git.internal:8443");

    const httpsPort = effectiveRemoteInfo({
      fetchUrl: "https://git.example.com:3000/alice/acme.git",
      pushUrl: "https://git.example.com:3000/alice/acme.git",
    });
    expect(httpsPort.provider).toBe("other");
    expect(httpsPort.displayHost).toBe("git.example.com:3000");
    expect(httpsPort.webRoot).toBe("https://git.example.com:3000");

    // Gitea/Forgejo HTTP remotes infer reverse-proxy subpath without an override.
    const giteaSubpath = effectiveRemoteInfo({
      fetchUrl: "http://git.lan:3000/git/alice/acme.git",
      pushUrl: "http://git.lan:3000/git/alice/acme.git",
      forgeOverride: "gitea",
    });
    expect(giteaSubpath.webRoot).toBe("http://git.lan:3000/git");

    // GitLab nested namespaces keep the bare origin as webRoot.
    const gitlabNested = effectiveRemoteInfo({
      fetchUrl: "https://gitlab.example.com/org/team/acme.git",
      pushUrl: "https://gitlab.example.com/org/team/acme.git",
    });
    expect(gitlabNested.provider).toBe("gitlab");
    expect(gitlabNested.webRoot).toBe("https://gitlab.example.com");
  });

  it("extracts authorities and matches host[:port] following backend semantics", () => {
    expect(authorityFromHttpUrl("https://git.example.com:3000/alice/acme")).toBe("git.example.com:3000");
    expect(authorityFromHttpUrl("ssh://git@git.example.com:2222/a/b")).toBeNull();
    expect(webOriginForHost("git.example.com:3000")).toBe("https://git.example.com:3000");
    expect(webOriginForHost("http://git.lan:3000/git/")).toBe("http://git.lan:3000/git");
    expect(webOriginForHost("https://")).toBeNull();
    expect(webOriginForHost("", "github.com")).toBe("https://github.com");

    expect(normalizeCredentialHost("https://Git.Example.COM:3000/git")).toBe("git.example.com:3000");
    expect(normalizeCredentialHost("http://git.lan:3000/")).toBe("git.lan:3000");
    expect(normalizeCredentialHost("git.example.com:3000/sub")).toBe("git.example.com:3000");
    expect(normalizeCredentialHost("https://")).toBe("");
    expect(normalizeCredentialHost("[::1]:8443")).toBe("[::1]:8443");

    expect(giteaProbeRoot("https://git.example.com/git/alice/repo.git")).toBe("https://git.example.com/git");
    expect(giteaProbeRoot("http://git.lan:3000/sub/path/alice/repo.git")).toBe("http://git.lan:3000/sub/path");
    expect(giteaProbeRoot("https://git.example.com:3000/alice/repo.git")).toBe("https://git.example.com:3000");
    expect(giteaProbeRoot("ssh://git@git.example.com:2222/alice/repo.git")).toBe("https://git.example.com");

    expect(splitAuthority("[::1]:8443")).toEqual({ hostname: "::1", port: "8443" });
    expect(authoritiesMatch("ghe.corp:8443", "ghe.corp")).toBe(true);
    expect(authoritiesMatch("git.example.com:3000", "git.example.com:3000")).toBe(true);
    expect(authoritiesMatch("git.example.com:3000", "git.example.com:4000")).toBe(false);
    expect(authoritiesMatch("git.example.com:3000", "other.example.com:3000")).toBe(false);
  });
});
