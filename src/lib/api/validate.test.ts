import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { IpcValidationError, parse } from "./validate";
import { api } from "./index";
import { repoGraphFastSchema, repoGraphSchema } from "./schemas";
import { emptyAdvancedState } from "@/lib/advancedRepoState";

beforeEach(() => invokeMock.mockReset());

describe("parse / IpcValidationError", () => {
  const schema = z.object({ a: z.number(), nested: z.object({ b: z.string() }) });

  it("returns the typed value when the payload matches", () => {
    expect(parse(schema, { a: 1, nested: { b: "ok" } }, "cmd")).toEqual({
      a: 1,
      nested: { b: "ok" },
    });
  });

  it("throws IpcValidationError naming the command and the offending field path", () => {
    try {
      parse(schema, { a: "nope", nested: {} }, "commit_graph");
      throw new Error("expected parse to throw");
    } catch (e) {
      expect(e).toBeInstanceOf(IpcValidationError);
      const err = e as IpcValidationError;
      expect(err.command).toBe("commit_graph");
      expect(err.message).toContain('Malformed response from "commit_graph"');
      // Field paths from the schema appear in the summary.
      expect(err.message).toContain("a:");
      expect(err.message).toContain("nested.b:");
    }
  });
});

// End-to-end proof that the validation is actually wired into the lib/api seam:
// a deliberate field mismatch from `invoke` surfaces here as a clear, named
// error instead of an undefined-access crash deep in a component (GL-57).
describe("lib/api seam validation", () => {
  it("commit_graph: rejects a payload missing a required field, accepts a valid one", async () => {
    invokeMock.mockResolvedValueOnce({ commits: [], edges: [], laneCount: 1, head: null, wipLane: null }); // no `truncated`
    await expect(api.commitGraph("/r")).rejects.toThrow(/commit_graph[\s\S]*truncated/);

    const valid = { commits: [], edges: [], laneCount: 1, head: null, wipLane: null, truncated: false };
    invokeMock.mockResolvedValueOnce(valid);
    await expect(api.commitGraph("/r")).resolves.toBe(valid);
  });

  it("commit_graph: rejects malformed nested commit, ref, stash, and edge fields", async () => {
    const baseCommit = {
      id: "abc",
      shortId: "abc",
      summary: "init",
      body: "",
      authorName: "Ada",
      authorEmail: "ada@example.com",
      timestamp: 1,
      parents: ["def"],
      lane: 0,
      row: 0,
      refs: [{ name: "main", kind: "branch", targetOid: null }],
      stash: null,
    };
    const baseEdge = {
      fromRow: 0,
      fromLane: 0,
      toRow: 1,
      toLane: 0,
      parentIndex: 0,
      color: 0,
    };
    const baseGraph = {
      commits: [baseCommit],
      edges: [baseEdge],
      laneCount: 1,
      wipLane: null,
      head: "abc",
      truncated: false,
    };

    invokeMock.mockResolvedValueOnce({
      ...baseGraph,
      commits: [{ ...baseCommit, refs: [{ name: "main", kind: "invalid" }] }],
    });
    await expect(api.commitGraph("/r")).rejects.toThrow(/commit_graph[\s\S]*commits\.0\.refs\.0\.kind/);

    invokeMock.mockResolvedValueOnce({
      ...baseGraph,
      commits: [{ ...baseCommit, parents: [123] }],
    });
    await expect(api.commitGraph("/r")).rejects.toThrow(/commit_graph[\s\S]*commits\.0\.parents\.0/);

    invokeMock.mockResolvedValueOnce({
      ...baseGraph,
      commits: [{ ...baseCommit, stash: { index: "0", message: "wip" } }],
    });
    await expect(api.commitGraph("/r")).rejects.toThrow(/commit_graph[\s\S]*commits\.0\.stash\.index/);

    invokeMock.mockResolvedValueOnce({
      ...baseGraph,
      edges: [{ ...baseEdge, toRow: "1" }],
    });
    await expect(api.commitGraph("/r")).rejects.toThrow(/commit_graph[\s\S]*edges\.0\.toRow/);

    invokeMock.mockResolvedValueOnce(baseGraph);
    await expect(api.commitGraph("/r")).resolves.toBe(baseGraph);
  });

  it("repoGraphFastSchema: stays in lockstep with every key in repoGraphSchema shapes", () => {
    const makeValid = () => ({
      commits: [
        {
          id: "abc",
          shortId: "abc",
          summary: "init",
          body: "",
          authorName: "Ada",
          authorEmail: "ada@example.com",
          timestamp: 1,
          parents: ["def"],
          lane: 0,
          row: 0,
          refs: [{ name: "main", kind: "branch" as const, targetOid: "abc" }],
          stash: { index: 0, message: "wip" },
        },
      ],
      edges: [
        {
          fromRow: 0,
          fromLane: 0,
          toRow: 1,
          toLane: 0,
          parentIndex: 0,
          color: 0,
        },
      ],
      laneCount: 1,
      wipLane: 0,
      head: "abc",
      truncated: false,
    });

    const valid = makeValid();
    const fastValid = repoGraphFastSchema.safeParse(valid);
    expect(fastValid.success).toBe(true);
    if (fastValid.success) {
      expect(fastValid.data).toBe(valid);
    }

    const targets: Array<{
      label: string;
      shape: Record<string, unknown>;
      pick: (root: ReturnType<typeof makeValid>) => Record<string, unknown>;
    }> = [
      { label: "RepoGraph", shape: repoGraphSchema.shape, pick: (root) => root },
      {
        label: "CommitNode",
        shape: repoGraphSchema.shape.commits.element.shape,
        pick: (root) => root.commits[0],
      },
      {
        label: "GraphEdge",
        shape: repoGraphSchema.shape.edges.element.shape,
        pick: (root) => root.edges[0],
      },
      {
        label: "RefLabel",
        shape: repoGraphSchema.shape.commits.element.shape.refs.element.shape,
        pick: (root) => root.commits[0].refs[0],
      },
      {
        label: "StashRef",
        shape: repoGraphSchema.shape.commits.element.shape.stash.unwrap().unwrap().shape,
        pick: (root) => root.commits[0].stash,
      },
    ];

    for (const { label, shape, pick } of targets) {
      for (const key of Object.keys(shape)) {
        const wrongTypePayload = makeValid();
        pick(wrongTypePayload)[key] = Symbol("bad");
        expect(repoGraphSchema.safeParse(wrongTypePayload).success, `${label}.${key} (zod wrong type)`).toBe(false);
        expect(repoGraphFastSchema.safeParse(wrongTypePayload).success, `${label}.${key} (fast wrong type)`).toBe(false);

        const deletedPayload = makeValid();
        delete pick(deletedPayload)[key];
        if (!repoGraphSchema.safeParse(deletedPayload).success) {
          expect(repoGraphFastSchema.safeParse(deletedPayload).success, `${label}.${key} (fast missing)`).toBe(false);
        }
      }
    }
  });

  it("working_changes: defaults a missing `conflicted`/`advanced`, rejects a wrong-typed field", async () => {
    invokeMock.mockResolvedValueOnce({ staged: [], unstaged: [] });
    await expect(api.workingChanges("/r")).resolves.toEqual({
      staged: [],
      unstaged: [],
      conflicted: [],
      advanced: emptyAdvancedState,
    });

    invokeMock.mockResolvedValueOnce({ staged: "not-an-array", unstaged: [] });
    await expect(api.workingChanges("/r")).rejects.toThrow(IpcValidationError);
  });

  it("file_diff: rejects a payload missing the line stats", async () => {
    invokeMock.mockResolvedValueOnce({ path: "a.ts", status: "M", binary: false, hunks: [] });
    await expect(api.fileDiff("/r", "a.ts", false)).rejects.toThrow(/file_diff/);

    const valid = {
      path: "a.ts",
      status: "M",
      add: 1,
      del: 0,
      binary: false,
      hunks: [],
      truncated: false,
    };
    invokeMock.mockResolvedValueOnce(valid);
    await expect(api.fileDiff("/r", "a.ts", false)).resolves.toEqual(valid);
  });

  it("pull_request_detail: rejects an invalid enum value", async () => {
    const valid = {
      number: 1,
      title: "t",
      state: "OPEN",
      headRef: "h",
      headOid: "",
      baseRef: "b",
      author: { login: "x", name: "X" },
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01T00:00:00Z",
      additions: 0,
      deletions: 0,
      changedFiles: 0,
      isDraft: false,
      url: "https://example/pr/1",
      mergeable: "UNKNOWN",
      body: "",
      comments: 0,
      files: [],
      commentList: [],
      reviewers: [],
      reviews: [],
      assignees: [],
      labels: [],
      milestone: null,
      commits: [],
    };
    invokeMock.mockResolvedValueOnce(valid);
    await expect(api.pullRequestDetail("/r", 1)).resolves.toMatchObject({ number: 1 });

    invokeMock.mockResolvedValueOnce({ ...valid, mergeable: "NOT_A_STATE" });
    await expect(api.pullRequestDetail("/r", 1)).rejects.toThrow(/pull_request_detail/);

    // PR `state` is non-exhaustive (Rust `PrState::Other`): an unknown value
    // passes through verbatim; only a non-string is malformed.
    invokeMock.mockResolvedValueOnce({ ...valid, state: "QUEUED" });
    await expect(api.pullRequestDetail("/r", 1)).resolves.toMatchObject({ state: "QUEUED" });
    invokeMock.mockResolvedValueOnce({ ...valid, state: 1 });
    await expect(api.pullRequestDetail("/r", 1)).rejects.toThrow(/pull_request_detail/);
  });

  // Review `state` is a raw, non-exhaustive gh value on the Rust side (GL-112):
  // a state this build doesn't know must degrade to COMMENTED, not throw and
  // take the whole PR detail pane down with it.
  it("pull_request_detail: tolerates an unknown review state", async () => {
    const detail = {
      number: 1,
      title: "t",
      state: "OPEN",
      headRef: "h",
      headOid: "",
      baseRef: "b",
      author: { login: "x", name: "X" },
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01T00:00:00Z",
      additions: 0,
      deletions: 0,
      changedFiles: 0,
      isDraft: false,
      url: "https://example/pr/1",
      mergeable: "UNKNOWN",
      body: "",
      comments: 0,
      files: [],
      commentList: [],
      reviewers: [],
      reviews: [
        { author: { login: "a", name: "A" }, state: "APPROVED" },
        { author: { login: "b", name: "B" }, state: "SOME_FUTURE_STATE" },
      ],
      assignees: [],
      labels: [],
      milestone: null,
      commits: [],
    };
    invokeMock.mockResolvedValueOnce(detail);
    await expect(api.pullRequestDetail("/r", 1)).resolves.toMatchObject({
      reviews: [
        { author: { login: "a", name: "A" }, state: "APPROVED" },
        { author: { login: "b", name: "B" }, state: "COMMENTED" },
      ],
    });
  });

  it("pull_request_diff: rejects a wrong-typed field, accepts a valid per-commit diff", async () => {
    const valid = {
      path: "a.ts",
      status: "M",
      add: 1,
      del: 0,
      binary: false,
      hunks: [],
      truncated: false,
      commitOid: "abc123",
      commitSubject: "GL-122 group diff by commit",
    };
    invokeMock.mockResolvedValueOnce([{ ...valid, add: "one" }]);
    await expect(api.pullRequestDiff("/r", 1)).rejects.toThrow(/pull_request_diff/);

    invokeMock.mockResolvedValueOnce([valid]);
    await expect(api.pullRequestDiff("/r", 1)).resolves.toEqual([valid]);
  });

  it("pull_request_review_threads: rejects a payload missing the resolve state", async () => {
    const valid = {
      id: "RT_1",
      path: "a.ts",
      line: 3,
      isResolved: false,
      isOutdated: false,
      commentsTruncated: false,
      diffHunk: "@@ -1 +1 @@\n+ok",
      comments: [],
    };
    invokeMock.mockResolvedValueOnce({
      threads: [{ ...valid, isResolved: undefined }],
      truncated: false,
    });
    await expect(api.pullRequestReviewThreads("/r", 1)).rejects.toThrow(
      /pull_request_review_threads/,
    );

    invokeMock.mockResolvedValueOnce({ threads: [valid], truncated: false });
    await expect(api.pullRequestReviewThreads("/r", 1)).resolves.toEqual({
      threads: [valid],
      truncated: false,
    });
  });

  // Check state buckets come normalized from Rust today, but a newer backend
  // may grow a fifth bucket — degrade it to "pending", don't drop the tab.
  it("pull_request_checks: tolerates an unknown state, rejects a wrong shape", async () => {
    invokeMock.mockResolvedValueOnce([
      { name: "build", state: "pass" },
      { name: "future", state: "quarantined" },
    ]);
    await expect(api.pullRequestChecks("/r", 1)).resolves.toEqual([
      { name: "build", state: "pass" },
      { name: "future", state: "pending" },
    ]);

    invokeMock.mockResolvedValueOnce([{ state: "pass" }]); // no `name`
    await expect(api.pullRequestChecks("/r", 1)).rejects.toThrow(/pull_request_checks/);
  });

  it("forge_server_login: passes the path and validates the status", async () => {
    const login = {
      provider: "gh",
      host: "github.com",
      installed: true,
      supported: true,
      requiredVersion: null,
      login: "octocat",
    };
    invokeMock.mockResolvedValueOnce(login);
    await expect(api.forgeServerLogin("/srv/app")).resolves.toEqual(login);
    expect(invokeMock).toHaveBeenLastCalledWith("forge_server_login", { path: "/srv/app" });

    invokeMock.mockResolvedValueOnce({ ...login, provider: "hg" });
    await expect(api.forgeServerLogin("/r")).rejects.toThrow(/forge_server_login/);
  });

  it("list_pull_requests / github_accounts / pr commits: reject malformed rows", async () => {
    const summary = {
      number: 1,
      title: "t",
      state: "OPEN",
      headRef: "h",
      headOid: "",
      baseRef: "b",
      author: { login: "x", name: "X" },
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01T00:00:00Z",
      additions: 0,
      deletions: 0,
      changedFiles: 0,
      isDraft: false,
      url: "https://example/pr/1",
      mergeable: "UNKNOWN",
    };
    invokeMock.mockResolvedValueOnce([{ ...summary, number: "1" }]);
    await expect(api.listPullRequests("/r")).rejects.toThrow(/list_pull_requests/);
    invokeMock.mockResolvedValueOnce([summary]);
    await expect(api.listPullRequests("/r")).resolves.toEqual([summary]);

    const ghAccount = {
      provider: "gh",
      host: "github.com",
      accountId: "42",
      login: "alex",
      username: "alex",
      name: "Alex",
      email: "alex@example.com",
      id: 42,
      active: true,
      healthy: true,
      healthError: "",
    };
    invokeMock.mockResolvedValueOnce([{ provider: "gh", host: "github.com" }]); // missing the rest
    await expect(api.githubAccounts()).rejects.toThrow(/github_accounts/);
    invokeMock.mockResolvedValueOnce([ghAccount]);
    await expect(api.githubAccounts()).resolves.toEqual([ghAccount]);

    const validCommit = {
      oid: "abc",
      headline: "feat: x",
      authoredDate: "2026-01-01",
      authorName: "A",
      authorLogin: "a",
      verified: true,
    };
    invokeMock.mockResolvedValueOnce({
      commits: [{ ...validCommit, verified: "yes" }],
      truncated: false,
    });
    await expect(api.pullRequestCommits("/r", 1)).rejects.toThrow(/pull_request_commits/);

    invokeMock.mockResolvedValueOnce({ commits: [validCommit], truncated: false });
    await expect(api.pullRequestCommits("/r", 1)).resolves.toEqual({
      commits: [validCommit],
      truncated: false,
    });
  });
});
