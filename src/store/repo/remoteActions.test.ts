import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock the IPC boundary so the store's remote actions run headlessly. `vi.mock`
// is hoisted above the import below; `vi.hoisted` makes `invokeMock` exist in time.
const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { usePulls } from "@/store/pulls";
import { useRepo } from "@/store/repo";
import { capabilitiesFor } from "@/test/forgeFixtures";
import { emptyIpcPayload } from "@/test/ipcFixtures";
import { beginPublishedRepoSession } from "@/store/repoRequests";
import type { RemoteInfo, RepoSummary } from "@/lib/api";

const summary: RepoSummary = {
  path: "/repo",
  workdir: "/repo",
  headBranch: "main",
  headOid: null,
  detached: false,
  unborn: false,
  isWorktree: false,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue("");
  useRepo.setState({ summary: null, remotes: [] });
});

describe("repoRemoteActions", () => {
  // The actions are public on `useRepo` (RemotesPanel guards `!summary` itself,
  // but a future caller might not), so the no-repo guard is part of the contract.
  it("rejects every action with 'No repository' when no repo is open", async () => {
    const { listRemotes, addRemote, setRemoteUrl, setRemoteForgeConfig, saveRemoteConfig, removeRemote } =
      useRepo.getState();
    await expect(listRemotes()).rejects.toThrow("No repository");
    await expect(addRemote("upstream", "url")).rejects.toThrow("No repository");
    await expect(setRemoteUrl("origin", "url")).rejects.toThrow("No repository");
    await expect(setRemoteForgeConfig("origin", "gitea", null)).rejects.toThrow("No repository");
    await expect(
      saveRemoteConfig("origin", {
        url: "https://example.com/o/r.git",
        forgeConfigChanged: true,
        forgeOverride: "gitea",
        webUrlOverride: null,
      }),
    ).rejects.toThrow("No repository");
    await expect(removeRemote("origin")).rejects.toThrow("No repository");
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("routes each action to the matching command with the open repo's path", async () => {
    useRepo.setState({ summary });
    const {
      listRemotes,
      addRemote,
      setRemoteUrl,
      setRemoteForgeConfig,
      probeRemoteForge,
      removeRemote,
    } = useRepo.getState();

    const origin = {
      name: "origin",
      fetchUrl: "https://example.com/o/r.git",
      pushUrl: "https://example.com/o/r.git",
      isDefault: true,
    };
    invokeMock.mockResolvedValueOnce([origin]);
    await expect(listRemotes()).resolves.toEqual([origin]);
    // Not the *last* call: publishing the list re-resolves the per-remote
    // account bindings (GL-129), which reads the repo identity afterwards.
    expect(invokeMock).toHaveBeenCalledWith("list_remotes", { path: "/repo" });
    expect(useRepo.getState().remotes).toEqual([origin]);

    await addRemote("upstream", "https://example.com/u/r.git");
    expect(invokeMock).toHaveBeenLastCalledWith("add_remote", {
      path: "/repo",
      name: "upstream",
      url: "https://example.com/u/r.git",
    });

    await setRemoteUrl("origin", "https://example.com/me/changed.git");
    expect(invokeMock).toHaveBeenLastCalledWith("set_remote_url", {
      path: "/repo",
      name: "origin",
      url: "https://example.com/me/changed.git",
    });

    invokeMock.mockResolvedValueOnce(null);
    await setRemoteForgeConfig("origin", "gitea", "https://git.example.com:3000");
    expect(invokeMock).toHaveBeenLastCalledWith("set_remote_forge_config", {
      path: "/repo",
      name: "origin",
      forge: "gitea",
      webUrl: "https://git.example.com:3000",
    });

    invokeMock.mockResolvedValueOnce({
      kind: "gitea",
      version: "1.23.4",
      webUrl: "https://git.example.com:3000",
    });
    await expect(probeRemoteForge("https://git.example.com:3000")).resolves.toEqual({
      kind: "gitea",
      version: "1.23.4",
      webUrl: "https://git.example.com:3000",
    });
    expect(invokeMock).toHaveBeenLastCalledWith("probe_remote_forge", {
      webUrl: "https://git.example.com:3000",
    });

    await removeRemote("origin");
    // Not the last call: a removal re-reads the repository afterwards.
    expect(invokeMock).toHaveBeenCalledWith("remove_remote", { path: "/repo", name: "origin" });
  });

  it("resolves the path at call time, so a repo switch retargets the action", async () => {
    useRepo.setState({ summary });
    const { listRemotes } = useRepo.getState();
    useRepo.setState({ summary: { ...summary, path: "/other" } });
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "list_remotes" ? [] : ""),
    );
    await listRemotes();
    expect(invokeMock).toHaveBeenCalledWith("list_remotes", { path: "/other" });
  });

  it("publishes and returns only the latest overlapping remote list", async () => {
    useRepo.setState({ summary, remotes: [] });
    const slow = deferred<never[]>();
    const newest = [{
      name: "upstream",
      fetchUrl: "https://example.com/new.git",
      pushUrl: "https://example.com/new.git",
      isDefault: true,
    }];
    let calls = 0;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd !== "list_remotes") return Promise.resolve("");
      calls += 1;
      return calls === 1 ? slow.promise : Promise.resolve(newest);
    });

    const oldLoad = useRepo.getState().listRemotes();
    await expect(useRepo.getState().listRemotes()).resolves.toEqual(newest);
    slow.resolve([]);

    await expect(oldLoad).resolves.toEqual(newest);
    expect(useRepo.getState().remotes).toEqual(newest);
  });

  it("neutralizes a stale remote-list rejection after a newer success", async () => {
    useRepo.setState({ summary, remotes: [] });
    const slow = deferred<never[]>();
    const newest = [{
      name: "origin",
      fetchUrl: "https://example.com/new.git",
      pushUrl: "https://example.com/new.git",
      isDefault: true,
    }];
    let calls = 0;
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd !== "list_remotes") return Promise.resolve("");
      calls += 1;
      return calls === 1 ? slow.promise : Promise.resolve(newest);
    });

    const stale = useRepo.getState().listRemotes();
    await useRepo.getState().listRemotes();
    slow.reject(new Error("old remote failure"));

    await expect(stale).resolves.toEqual(newest);
    expect(useRepo.getState().remotes).toEqual(newest);
  });

  it("saveRemoteConfig keeps both writes on the repository captured at start even after a repo switch", async () => {
    const refreshMock = vi.fn().mockResolvedValue(true);
    beginPublishedRepoSession();
    useRepo.setState({ summary: { ...summary, path: "/repo-a" }, remotes: [], refresh: refreshMock });

    const setUrlDeferred = deferred<string>();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "set_remote_url") return setUrlDeferred.promise;
      if (cmd === "set_remote_forge_config") return Promise.resolve(null);
      if (cmd === "list_remotes") return Promise.resolve([]);
      return Promise.resolve("");
    });

    const pending = useRepo.getState().saveRemoteConfig("origin", {
      url: "https://git.example.com:3000/alice/repo.git",
      forgeConfigChanged: true,
      forgeOverride: "gitea",
      webUrlOverride: "https://git.example.com:3000/git",
    });

    // Switch to another repo while set_remote_url is still in flight.
    beginPublishedRepoSession();
    useRepo.setState({ summary: { ...summary, path: "/repo-b" } });
    setUrlDeferred.resolve("");

    await pending;

    expect(invokeMock).toHaveBeenCalledWith("set_remote_url", {
      path: "/repo-a",
      name: "origin",
      url: "https://git.example.com:3000/alice/repo.git",
    });
    expect(invokeMock).toHaveBeenCalledWith("set_remote_forge_config", {
      path: "/repo-a",
      name: "origin",
      forge: "gitea",
      webUrl: "https://git.example.com:3000/git",
    });
    expect(invokeMock).not.toHaveBeenCalledWith(
      "set_remote_forge_config",
      expect.objectContaining({ path: "/repo-b" }),
    );
    expect(invokeMock).not.toHaveBeenCalledWith("list_remotes", expect.anything());
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("saveRemoteConfig refreshes persisted remotes when the second write fails (partial failure)", async () => {
    const refreshMock = vi.fn().mockResolvedValue(true);
    beginPublishedRepoSession();
    useRepo.setState({ summary, remotes: [], refresh: refreshMock });

    const persisted = [
      {
        name: "origin",
        fetchUrl: "https://git.example.com:3000/alice/new.git",
        pushUrl: "https://git.example.com:3000/alice/new.git",
        isDefault: true,
      },
    ];
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "set_remote_url") return Promise.resolve("");
      if (cmd === "set_remote_forge_config") return Promise.reject(new Error("config write failed"));
      if (cmd === "list_remotes") return Promise.resolve(persisted);
      return Promise.resolve("");
    });

    await expect(
      useRepo.getState().saveRemoteConfig("origin", {
        url: "https://git.example.com:3000/alice/new.git",
        forgeConfigChanged: true,
        forgeOverride: "gitea",
        webUrlOverride: null,
      }),
    ).rejects.toThrow("config write failed");

    expect(invokeMock).toHaveBeenCalledWith("list_remotes", { path: "/repo" });
    expect(useRepo.getState().remotes).toEqual(persisted);
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("saveRemoteConfig skips refresh on partial failure if the repo session changed mid-save", async () => {
    const refreshMock = vi.fn().mockResolvedValue(true);
    beginPublishedRepoSession();
    useRepo.setState({ summary: { ...summary, path: "/repo-a" }, remotes: [], refresh: refreshMock });

    const setUrlDeferred = deferred<string>();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "set_remote_url") return setUrlDeferred.promise;
      if (cmd === "set_remote_forge_config") return Promise.reject(new Error("override failed"));
      if (cmd === "list_remotes") return Promise.resolve([]);
      return Promise.resolve("");
    });

    const pending = useRepo.getState().saveRemoteConfig("origin", {
      url: "https://git.example.com:3000/alice/new.git",
      forgeConfigChanged: true,
      forgeOverride: "gitea",
      webUrlOverride: null,
    });

    beginPublishedRepoSession();
    useRepo.setState({ summary: { ...summary, path: "/repo-b" } });
    setUrlDeferred.resolve("");

    await expect(pending).rejects.toThrow("override failed");
    expect(invokeMock).not.toHaveBeenCalledWith("list_remotes", expect.anything());
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("saveRemoteConfig refreshes persisted state when a forge-only save fails mid-command", async () => {
    const refreshMock = vi.fn().mockResolvedValue(true);
    beginPublishedRepoSession();
    useRepo.setState({ summary, remotes: [], refresh: refreshMock });

    const partiallyPersisted = [
      {
        name: "origin",
        fetchUrl: "https://git.example.com:3000/alice/repo.git",
        pushUrl: "https://git.example.com:3000/alice/repo.git",
        isDefault: true,
        forgeOverride: "gitea",
      },
    ];
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "set_remote_forge_config") {
        return Promise.reject(new Error("failed writing gitlaneWebUrl after gitlaneForge"));
      }
      if (cmd === "list_remotes") return Promise.resolve(partiallyPersisted);
      return Promise.resolve("");
    });

    await expect(
      useRepo.getState().saveRemoteConfig("origin", {
        url: null,
        forgeConfigChanged: true,
        forgeOverride: "gitea",
        webUrlOverride: "https://git.example.com:3000/git",
      }),
    ).rejects.toThrow("failed writing gitlaneWebUrl after gitlaneForge");

    expect(invokeMock).toHaveBeenCalledWith("list_remotes", { path: "/repo" });
    expect(useRepo.getState().remotes).toEqual(partiallyPersisted);
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });
});

describe("default remote changes and pull requests", () => {
  const realRefresh = useRepo.getState().refresh;
  const REPO_A = "https://github.com/org/repo-a.git";
  const REPO_B = "git@github.com:org/repo-b.git";
  const remote = (over: Partial<RemoteInfo> = {}): RemoteInfo => ({
    name: "origin",
    fetchUrl: REPO_A,
    pushUrl: REPO_A,
    isDefault: true,
    ...over,
  });
  const setup = (refresh: () => Promise<boolean>, remotes = [remote()]) => {
    beginPublishedRepoSession();
    useRepo.setState({ summary, remotes, refresh, loading: false, forge: null });
    usePulls.setState({ pullRequests: [{ num: 7 }] as never, prsFetchedAt: 1 });
  };
  const save = (name: string, url: string | null, forge?: string) =>
    useRepo.getState().saveRemoteConfig(name, {
      url,
      forgeConfigChanged: forge !== undefined,
      forgeOverride: forge ?? null,
      webUrlOverride: null,
    });
  const prsKept = () => usePulls.getState().pullRequests.length === 1;
  const listed = () => invokeMock.mock.calls.some(([cmd]) => cmd === "list_remotes");

  it("drops the old PRs before refreshing, without listing remotes first", async () => {
    const refresh = vi.fn(async () => {
      expect(prsKept()).toBe(false);
      expect(listed()).toBe(false);
      return true;
    });
    setup(refresh);
    await save("origin", REPO_B);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(listed()).toBe(false);
  });

  it("drops them when only the forge changes, and when the remote is removed", async () => {
    setup(async () => true);
    invokeMock.mockResolvedValueOnce(null);
    await save("origin", null, "gitea");
    expect(prsKept()).toBe(false);

    setup(async () => true);
    await useRepo.getState().removeRemote("origin");
    expect(prsKept()).toBe(false);
  });

  it("keeps them for a protocol switch and for another remote", async () => {
    setup(async () => true, [remote(), remote({ name: "upstream", isDefault: false })]);
    await save("origin", "git@github.com:org/repo-a.git");
    await save("upstream", REPO_B);
    await useRepo.getState().removeRemote("upstream");
    expect(prsKept()).toBe(true);
  });

  it("drops them when the remote that provides them is not the default", async () => {
    const upstream = remote({ name: "upstream", isDefault: false });
    const act = [() => save("upstream", REPO_B), () => useRepo.getState().removeRemote("upstream")];
    for (const run of act) {
      // `gh repo set-default` picked upstream over a recognised default.
      setup(async () => true, [remote(), upstream]);
      useRepo.setState({ forge: { prRemote: "upstream", prRemotes: ["upstream"] } as never });
      await run();
      expect(prsKept()).toBe(false);

      // The default is no known forge, so the backend falls through to upstream.
      const plain = "https://git.example.com/org/repo.git";
      setup(async () => true, [remote({ fetchUrl: plain, pushUrl: plain }), upstream]);
      useRepo.setState({ forge: null });
      await run();
      expect(prsKept()).toBe(false);
    }
  });

  it("drops them when the fetch URL moves to the repository already pushed to", async () => {
    setup(async () => true, [remote({ pushUrl: REPO_B })]);
    await save("origin", REPO_B);
    expect(prsKept()).toBe(false);
  });

  it("lists remotes itself when the refresh was deferred", async () => {
    setup(async () => false);
    invokeMock.mockImplementation((cmd: string) =>
      Promise.resolve(cmd === "list_remotes" ? [remote({ fetchUrl: REPO_B, pushUrl: REPO_B })] : ""),
    );
    await save("origin", REPO_B);
    expect(useRepo.getState().remotes[0].fetchUrl).toBe(REPO_B);
  });

  it("does not reload a repository opened while the removal ran", async () => {
    const refresh = vi.fn().mockResolvedValue(true);
    setup(refresh);
    const removal = deferred<string>();
    invokeMock.mockReturnValue(removal.promise);
    const pending = useRepo.getState().removeRemote("origin");
    beginPublishedRepoSession();
    useRepo.setState({ summary: { ...summary, path: "/other" } });
    removal.resolve("");
    await pending;
    expect(refresh).not.toHaveBeenCalled();
    expect(prsKept()).toBe(true);
  });

  // The real refresh: PRs load only once the new forge is published, and neither
  // a failed load nor an unsupported forge brings the old repository's PRs back.
  it.each([
    ["a failed PR load", "github", true],
    ["an unsupported forge", null, false],
  ])("loads PRs against the new forge only — %s", async (_, kind, loads) => {
    setup(realRefresh);
    const forge = {
      hasRemote: true,
      kind,
      forge: kind,
      host: "github.com",
      webUrl: "https://github.com/org/repo-b",
      capabilities: capabilitiesFor(kind as never),
    };
    useRepo.setState({ forge: { ...forge, kind: "github", webUrl: "https://github.com/org/repo-a" } as never });
    const forgeAtLoad: unknown[] = [];
    invokeMock.mockImplementation((cmd: string) => {
      switch (cmd) {
        case "open_repo":
          return Promise.resolve(summary);
        case "list_remotes":
          return Promise.resolve([remote({ fetchUrl: REPO_B, pushUrl: REPO_B })]);
        case "repo_forge":
          return Promise.resolve(forge);
        case "list_pull_requests":
          forgeAtLoad.push(useRepo.getState().forge?.webUrl);
          return Promise.reject(new Error("offline"));
        default:
          return Promise.resolve(emptyIpcPayload(cmd));
      }
    });

    await save("origin", REPO_B);
    await vi.waitFor(() => expect(usePulls.getState().prError).not.toBeNull());

    expect(useRepo.getState().forge?.webUrl).toBe("https://github.com/org/repo-b");
    expect(new Set(forgeAtLoad)).toEqual(new Set(loads ? ["https://github.com/org/repo-b"] : []));
    expect(usePulls.getState().pullRequests).toEqual([]);
  });
});
