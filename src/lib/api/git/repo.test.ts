import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { summary } from "@/test/repoFixtures";
import { repoApi } from "./repo";

/** The server's `open_repo` answer, reached through `remote_invoke`. */
function serverReports(path: string) {
  invokeMock.mockImplementation(async (cmd: string, args: { command?: string }) =>
    cmd === "remote_invoke" && args.command === "open_repo"
      ? { ...summary, path, workdir: path }
      : null,
  );
}

beforeEach(() => invokeMock.mockReset());

describe("openRepo on a remote repository", () => {
  it("returns the server's absolute paths as locators on the same host", async () => {
    serverReports("/srv/app");
    const opened = await repoApi.openRepo("ssh://devbox/srv/app");
    expect(opened.path).toBe("ssh://devbox/srv/app");
    expect(opened.workdir).toBe("ssh://devbox/srv/app");
  });

  it("rejects a server path without a leading slash instead of re-homing the tab", async () => {
    serverReports("@evil.example/srv/x");
    await expect(repoApi.openRepo("ssh://devbox/srv/app")).rejects.toThrow(/not absolute/);
  });
});

describe("probeDroppedPaths", () => {
  it("validates the batch and passes it through untouched", async () => {
    const probes = [
      { path: "/w/repo", kind: "repository", repoRoot: "/w/repo" },
      { path: "/w/plain", kind: "folder", repoRoot: null },
      { path: "/w/notes.txt", kind: "file", repoRoot: null },
      { path: "/w/gone", kind: "missing", repoRoot: null },
    ];
    invokeMock.mockResolvedValue(probes);
    await expect(repoApi.probeDroppedPaths(["/w/repo", "/w/plain"])).resolves.toEqual(probes);
    expect(invokeMock).toHaveBeenCalledWith("probe_dropped_paths", {
      paths: ["/w/repo", "/w/plain"],
    });
  });

  it("rejects a verdict outside the classified kinds", async () => {
    invokeMock.mockResolvedValue([{ path: "/w/x", kind: "symlink", repoRoot: null }]);
    await expect(repoApi.probeDroppedPaths(["/w/x"])).rejects.toThrow();
  });
});

describe("initRepoInPlace", () => {
  it("passes only path by default and preserveExistingGit when requested", async () => {
    invokeMock.mockResolvedValue("/w/plain");
    await expect(repoApi.initRepoInPlace("/w/plain")).resolves.toBe("/w/plain");
    expect(invokeMock).toHaveBeenLastCalledWith("init_repo_in_place", { path: "/w/plain" });

    await expect(repoApi.initRepoInPlace("/w/plain", { preserveExistingGit: true })).resolves.toBe("/w/plain");
    expect(invokeMock).toHaveBeenLastCalledWith("init_repo_in_place", {
      path: "/w/plain",
      preserveExistingGit: true,
    });
  });
});
