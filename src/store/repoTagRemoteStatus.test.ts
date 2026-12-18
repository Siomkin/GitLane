import { beforeEach, describe, expect, it, vi } from "vitest";
import { RefKind, type RemoteTagList, type RepoGraph, type RepoSummary } from "@/lib/api";
import { classifyTagRemoteStatus, TagRemoteStatus } from "@/lib/tagRemoteStatus";
import { emptyRemoteTags, type RepoState } from "@/store/repoTypes";
import { beginPublishedRepoSession } from "@/store/repoRequests";

const listRemoteTagsMock = vi.fn();

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      listRemoteTags: (...args: unknown[]) => listRemoteTagsMock(...args),
    },
  };
});

vi.mock("@/store/accounts", () => ({
  useAccounts: {
    getState: () => ({
      transportAuthForRemote: () => null,
    }),
  },
}));

import {
  invalidateRemoteTagsProbe,
  reconcileRemoteTagsForRemotes,
  recordRemoteTagDeleted,
  recordRemoteTagPushed,
  refreshRemoteTags,
  resetRemoteTagsProbe,
} from "./repoTagRemoteStatus";

const A = "a".repeat(40);
const B = "b".repeat(40);

function makeHarness(overrides: Partial<RepoState> = {}) {
  let state = {
    summary: { path: "/repos/demo" } as RepoSummary,
    remotes: [{ name: "origin", fetchUrl: "https://example.com/a/b.git", pushUrl: "https://example.com/a/b.git", isDefault: true }],
    remoteTags: emptyRemoteTags,
    graph: {
      commits: [
        {
          id: A,
          refs: [{ name: "v1.0.0", kind: RefKind.Tag, targetOid: A }],
        },
      ],
    } as unknown as RepoGraph,
    ...overrides,
  } as RepoState;

  const set = ((partial: Partial<RepoState> | ((s: RepoState) => Partial<RepoState>)) => {
    const patch = typeof partial === "function" ? partial(state) : partial;
    state = { ...state, ...patch };
  }) as unknown as Parameters<typeof refreshRemoteTags>[0];

  const get = (() => state) as unknown as Parameters<typeof refreshRemoteTags>[1];
  return { set, get, read: () => state };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("repoTagRemoteStatus", () => {
  beforeEach(() => {
    listRemoteTagsMock.mockReset();
    resetRemoteTagsProbe();
  });

  it("coalesces concurrent refreshes for the same repo and remote", async () => {
    const req = deferred<RemoteTagList>();
    listRemoteTagsMock.mockReturnValue(req.promise);
    const { set, get, read } = makeHarness();

    const p1 = refreshRemoteTags(set, get);
    const p2 = refreshRemoteTags(set, get);
    expect(listRemoteTagsMock).toHaveBeenCalledTimes(1);
    expect(read().remoteTags.status).toBe("loading");

    req.resolve({
      remote: "origin",
      tags: { "v1.0.0": { oid: A, peeledOid: null } },
      truncated: false,
      pushMatchesFetch: true,
    });
    await Promise.all([p1, p2]);

    expect(read().remoteTags.status).toBe("ready");
    expect(classifyTagRemoteStatus("v1.0.0", A, A, read().remoteTags)).toBe(TagRemoteStatus.Synced);
  });

  it("discards stale probe results after a repository switch", async () => {
    const req = deferred<RemoteTagList>();
    listRemoteTagsMock.mockReturnValue(req.promise);
    const { set, get, read } = makeHarness();

    const p = refreshRemoteTags(set, get);
    set({ summary: { path: "/repos/other" } as RepoSummary, remoteTags: emptyRemoteTags });
    invalidateRemoteTagsProbe();

    req.resolve({
      remote: "origin",
      tags: { "v1.0.0": { oid: A, peeledOid: null } },
      truncated: false,
      pushMatchesFetch: true,
    });
    await p;

    expect(read().remoteTags).toEqual(emptyRemoteTags);
  });

  it("applies optimistic push/delete when pushMatchesFetch is true and skips when false", () => {
    const { set, get, read } = makeHarness({
      remoteTags: {
        remote: "origin",
        status: "ready",
        tags: {},
        truncated: false,
        pushMatchesFetch: true,
        checkedAt: 1,
        error: null,
      },
    });

    recordRemoteTagPushed(set, get, "origin", "v1.0.0");
    expect(classifyTagRemoteStatus("v1.0.0", A, A, read().remoteTags)).toBe(TagRemoteStatus.Synced);

    recordRemoteTagDeleted(set, get, "origin", "v1.0.0");
    expect(classifyTagRemoteStatus("v1.0.0", A, A, read().remoteTags)).toBe(
      TagRemoteStatus.LocalOnly,
    );

    // Split pushurl (pushMatchesFetch === false) must not optimistically mutate fetch snapshot.
    set({
      remoteTags: {
        remote: "origin",
        status: "ready",
        tags: {},
        truncated: false,
        pushMatchesFetch: false,
        checkedAt: 2,
        error: null,
      },
    });
    recordRemoteTagPushed(set, get, "origin", "v1.0.0");
    expect(classifyTagRemoteStatus("v1.0.0", A, A, read().remoteTags)).toBe(
      TagRemoteStatus.LocalOnly,
    );
  });

  it("prevents an older in-flight refresh from reverting a newly pushed tag", async () => {
    const first = deferred<RemoteTagList>();
    const second = deferred<RemoteTagList>();
    listRemoteTagsMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const { set, get, read } = makeHarness({
      remoteTags: {
        remote: "origin",
        status: "ready",
        tags: {},
        truncated: false,
        pushMatchesFetch: true,
        checkedAt: 1,
        error: null,
      },
    });

    const p1 = refreshRemoteTags(set, get, { force: true });
    // User pushes v1.0.0 while first refresh is in flight.
    recordRemoteTagPushed(set, get, "origin", "v1.0.0");
    expect(classifyTagRemoteStatus("v1.0.0", A, A, read().remoteTags)).toBe(TagRemoteStatus.Synced);

    // Older refresh resolves without v1.0.0 — must be discarded and trigger resync.
    first.resolve({
      remote: "origin",
      tags: {},
      truncated: false,
      pushMatchesFetch: true,
    });
    await p1;

    expect(classifyTagRemoteStatus("v1.0.0", A, A, read().remoteTags)).toBe(TagRemoteStatus.Synced);
    expect(listRemoteTagsMock).toHaveBeenCalledTimes(2);

    second.resolve({
      remote: "origin",
      tags: { "v1.0.0": { oid: A, peeledOid: null } },
      truncated: false,
      pushMatchesFetch: true,
    });
    await Promise.resolve();
    expect(classifyTagRemoteStatus("v1.0.0", A, A, read().remoteTags)).toBe(TagRemoteStatus.Synced);
  });

  it("clears stale tags to unknown when a subsequent refresh fails", async () => {
    listRemoteTagsMock
      .mockResolvedValueOnce({
        remote: "origin",
        tags: { "v1.0.0": { oid: A, peeledOid: null } },
        truncated: false,
        pushMatchesFetch: true,
      })
      .mockRejectedValueOnce(new Error("Could not resolve host"));

    const { set, get, read } = makeHarness();

    await refreshRemoteTags(set, get);
    expect(classifyTagRemoteStatus("v1.0.0", A, A, read().remoteTags)).toBe(TagRemoteStatus.Synced);

    await refreshRemoteTags(set, get, { force: true });
    expect(read().remoteTags.status).toBe("error");
    expect(read().remoteTags.tags).toBeNull();
    expect(classifyTagRemoteStatus("v1.0.0", A, A, read().remoteTags)).toBe(
      TagRemoteStatus.Unknown,
    );
    expect(classifyTagRemoteStatus("v2.0.0", B, B, read().remoteTags)).toBe(
      TagRemoteStatus.Unknown,
    );
  });

  it("invalidates cached snapshot and in-flight probes when default remote URL or selection changes", async () => {
    const req = deferred<RemoteTagList>();
    listRemoteTagsMock.mockReturnValueOnce(req.promise);
    const { set, get, read } = makeHarness();

    const p = refreshRemoteTags(set, get);
    const nextRemotes = [
      {
        name: "origin",
        fetchUrl: "https://example.com/a/new-repo.git",
        pushUrl: "https://example.com/a/new-repo.git",
        isDefault: true,
      },
    ];
    const nextRemoteTags = reconcileRemoteTagsForRemotes(
      read().remotes,
      nextRemotes,
      read().remoteTags,
    );
    set({ remotes: nextRemotes, remoteTags: nextRemoteTags });
    expect(read().remoteTags).toEqual(emptyRemoteTags);

    req.resolve({
      remote: "origin",
      tags: { "v1.0.0": { oid: A, peeledOid: null } },
      truncated: false,
      pushMatchesFetch: true,
    });
    await p;
    // Stale response from old URL must be discarded.
    expect(read().remoteTags).toEqual(emptyRemoteTags);

    // Unchanged default remote preserves existing snapshot.
    const ready = {
      remote: "origin",
      status: "ready" as const,
      tags: { "v1.0.0": { oid: A, peeledOid: null } },
      truncated: false,
      pushMatchesFetch: true,
      checkedAt: 10,
      error: null,
    };
    expect(reconcileRemoteTagsForRemotes(nextRemotes, nextRemotes, ready)).toBe(ready);
    // Removing the default remote clears snapshot back to idle.
    expect(reconcileRemoteTagsForRemotes(nextRemotes, [], ready)).toEqual(emptyRemoteTags);
  });

  it("recovers from loading when an older in-flight refresh fails after a tag mutation", async () => {
    const first = deferred<RemoteTagList>();
    const second = deferred<RemoteTagList>();
    listRemoteTagsMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    // First-time probe (tags: null) where a split-pushurl or remote delete cannot
    // publish a ready snapshot on its own.
    const { set, get, read } = makeHarness();
    const p1 = refreshRemoteTags(set, get);
    expect(read().remoteTags.status).toBe("loading");

    // Tag mutation lands while first probe is still in flight.
    recordRemoteTagDeleted(set, get, "origin", "v1.0.0");

    // Older probe fails — must schedule a resync instead of leaving status stuck in "loading".
    first.reject(new Error("transient failure"));
    await p1;
    expect(listRemoteTagsMock).toHaveBeenCalledTimes(2);

    second.resolve({
      remote: "origin",
      tags: {},
      truncated: false,
      pushMatchesFetch: true,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(read().remoteTags.status).toBe("ready");
  });

  it("does not trigger a resync when a stale probe settles after switching A -> B -> A", async () => {
    const req = deferred<RemoteTagList>();
    listRemoteTagsMock.mockReturnValueOnce(req.promise);
    const { set, get, read } = makeHarness();

    const p = refreshRemoteTags(set, get);
    // Switch A -> B -> A (rotates publishedRepoSession and invalidates probe,
    // leaving reopened A idle with the same path and remote signature).
    beginPublishedRepoSession();
    invalidateRemoteTagsProbe();
    beginPublishedRepoSession();
    invalidateRemoteTagsProbe();
    set({ remoteTags: emptyRemoteTags });

    req.resolve({
      remote: "origin",
      tags: { "v1.0.0": { oid: A, peeledOid: null } },
      truncated: false,
      pushMatchesFetch: true,
    });
    await p;

    // Must not schedule a fresh network request or populate reopened A.
    expect(listRemoteTagsMock).toHaveBeenCalledTimes(1);
    expect(read().remoteTags).toEqual(emptyRemoteTags);
  });
});
