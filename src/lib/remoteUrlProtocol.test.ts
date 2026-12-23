import { describe, expect, it } from "vitest";
import {
  convertRemoteUrlProtocol,
  detectRemoteProtocol,
  RemoteProtocol,
  type RemoteProtocolOptions,
} from "./remoteUrlProtocol";

const toSsh = (url: string, opts?: RemoteProtocolOptions) => convertRemoteUrlProtocol(url, RemoteProtocol.Ssh, opts);
const toHttps = (url: string, opts?: RemoteProtocolOptions) =>
  convertRemoteUrlProtocol(url, RemoteProtocol.Https, opts);

describe("convertRemoteUrlProtocol", () => {
  it.each([
    ["https://alice@github.com/org/repo.git", "git@github.com:org/repo.git"],
    ["https://github.com/org/repo", "git@github.com:org/repo"],
    ["https://bitbucket.org/org/repo.git", "git@bitbucket.org:org/repo.git"],
    ["https://gitlab.com/group/sub/repo.git", "git@gitlab.com:group/sub/repo.git"],
    ["https://github.com:443/org/repo.git", "git@github.com:org/repo.git"],
    ["http://git.example.com:80/org/repo.git", "git@git.example.com:org/repo.git"],
    ["https://[::1]/org/repo.git", "ssh://git@[::1]/org/repo.git"],
  ])("HTTPS to SSH: %s", (from, to) => expect(toSsh(from)).toEqual({ url: to, carriedPort: null }));

  it.each([
    ["git@github.com:org/repo", "https://github.com/org/repo"],
    ["ssh://git@git.example.com:2222/org/repo.git", "https://git.example.com/org/repo.git"],
    ["ssh://git@[::1]/org/repo.git", "https://[::1]/org/repo.git"],
    ["ssh://git@ssh.github.com:443/org/repo.git", "https://github.com/org/repo.git"],
    ["ssh://git@altssh.gitlab.com:443/org/repo.git", "https://gitlab.com/org/repo.git"],
    ["ssh://git@altssh.bitbucket.org:443/org/repo.git", "https://bitbucket.org/org/repo.git"],
  ])("SSH to HTTPS: %s", (from, to) => expect(toHttps(from)).toEqual({ url: to, carriedPort: null }));

  it("carries a non-default port into ssh:// and reports it", () => {
    expect(toSsh("https://git.example.com:8443/org/repo.git")).toEqual({
      url: "ssh://git@git.example.com:8443/org/repo.git",
      carriedPort: "8443",
    });
  });

  it("leaves a URL already on the target protocol alone", () => {
    expect(toHttps(" https://alice@github.com/org/repo.git ")?.url).toBe("https://alice@github.com/org/repo.git");
  });

  it("adds and strips the web root's subpath, once", () => {
    const webRoot = "https://git.example.com:8443/gitea";
    expect(toHttps("ssh://git@git.example.com:2222/org/repo.git", { webRoot })?.url).toBe(`${webRoot}/org/repo.git`);
    expect(toHttps("git@git.example.com:gitea/org/repo.git", { webRoot })?.url).toBe(`${webRoot}/org/repo.git`);
    expect(toSsh("https://git.example.com/gitea/org/repo.git", { webRoot })?.url).toBe(
      "git@git.example.com:org/repo.git",
    );
    // `gitea` is the owner here, and `gitea-tools` only starts like the subpath.
    expect(toSsh("https://git.example.com/gitea/repo.git", { webRoot })?.url).toBe("git@git.example.com:gitea/repo.git");
    expect(toSsh("https://git.example.com/gitea-tools/a/b", { webRoot })?.url).toBe("git@git.example.com:gitea-tools/a/b");
  });

  it("ignores a web root for another host, or an unparsable one", () => {
    expect(toHttps("git@gitlab.com:team/app.git", { webRoot: "https://github.com" })?.url).toBe(
      "https://gitlab.com/team/app.git",
    );
    expect(toHttps("git@gitlab.com:team/app.git", { webRoot: "nope" })?.url).toBe("https://gitlab.com/team/app.git");
  });

  it.each([
    "",
    "not a url",
    "https://***@github.com/org/repo.git",
    "https://git.example.com/org/repo.git?ref=main",
    "https://git.example.com/org/repo.git#readme",
    "git://git.example.com/org/repo.git",
    "https://dev.azure.com/org/project/_git/repo",
    "git@ssh.dev.azure.com:v3/org/project/repo",
    "https://tfs.example.com/org/project/_git/repo",
    "https://bitbucket.example.com/scm/proj/repo.git",
    "ssh://git@bitbucket.example.com:7999/proj/repo.git",
  ])("cannot convert %j", (url) => {
    expect(toSsh(url)).toBeNull();
    expect(toHttps(url)).toBeNull();
    expect(detectRemoteProtocol(url)).toBeNull();
  });

  it.each(["azure-devops", "bitbucket"])("cannot convert a self-hosted remote set to %s", (forgeOverride) => {
    const url = "https://git.example.com/scm/proj/repo.git";
    expect(toSsh(url, { forgeOverride })).toBeNull();
    expect(detectRemoteProtocol(url, { forgeOverride })).toBeNull();
  });
});

describe("detectRemoteProtocol", () => {
  it("names the transport", () => {
    expect(detectRemoteProtocol("http://git.example.com/org/repo")).toBe(RemoteProtocol.Https);
    expect(detectRemoteProtocol("git@github.com:org/repo.git")).toBe(RemoteProtocol.Ssh);
    expect(detectRemoteProtocol("ssh://git@github.com/org/repo.git")).toBe(RemoteProtocol.Ssh);
  });
});
