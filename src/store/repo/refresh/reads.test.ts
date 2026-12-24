import { beforeEach, describe, expect, it, vi } from "vitest";
import { MergeStepKind, MergeStepStatus, type MergeHistory } from "@/lib/api";
import type { RepoGet, RepoSet, RepoState } from "@/store/repo/types";
import {
  beginPublishedRepoSession,
  graphRequests,
  metadataRequests,
  remotesRequests,
  worktreeRequests,
} from "@/store/repoRequests";
import { emptyAdvancedState } from "@/lib/advancedRepoState";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      commitGraph: vi.fn(),
      listBranches: vi.fn(),
      listWorktrees: vi.fn(),
      listStashes: vi.fn(),
      workingChanges: vi.fn(),
      repoForge: vi.fn(),
      listRemotes: vi.fn(),
      operationStatus: vi.fn(),
      listMergeHistory: vi.fn(),
    },
  };
});

import { api } from "@/lib/api";
import { fetchFullRefreshReads } from "./reads";
import { planRefreshPublication } from "./publish";

const PRIOR_HISTORY: MergeHistory = {
  branch: "main",
  headOid: "a".repeat(40),
  steps: [
    {
      beforeOid: "b".repeat(40),
      afterOid: "a".repeat(40),
      beforeShort: "bbbbbbb",
      afterShort: "aaaaaaa",
      source: "feature",
      kind: MergeStepKind.MergeCommit,
      status: MergeStepStatus.Active,
      timestamp: 1700000000,
      beforeAvailable: true,
      afterAvailable: true,
    },
  ],
  backIndex: 0,
  forwardIndex: null,
  forwardBlockedByGc: false,
  backRequiresConfirm: false,
  truncated: false,
};

describe("repoRefresh reads & mergeHistory preservation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("settles all refresh reads including listMergeHistory without rejecting on failure", async () => {
    vi.mocked(api.commitGraph).mockResolvedValueOnce({ commits: [] } as never);
    vi.mocked(api.listBranches).mockResolvedValueOnce([]);
    vi.mocked(api.listWorktrees).mockResolvedValueOnce([]);
    vi.mocked(api.listStashes).mockResolvedValueOnce({ entries: [], truncated: false });
    vi.mocked(api.workingChanges).mockResolvedValueOnce({
      staged: [],
      unstaged: [],
      conflicted: [],
      advanced: emptyAdvancedState,
    });
    vi.mocked(api.repoForge).mockResolvedValueOnce({ hasRemote: false } as never);
    vi.mocked(api.listRemotes).mockResolvedValueOnce([]);
    vi.mocked(api.operationStatus).mockResolvedValueOnce({ kind: "none" } as never);
    vi.mocked(api.listMergeHistory).mockRejectedValueOnce(new Error("reflog read failed"));

    const results = await fetchFullRefreshReads("/repo", 200);
    expect(api.listMergeHistory).toHaveBeenCalledWith("/repo");
    expect(results).toHaveLength(9);
    expect(results[8].status).toBe("rejected");
  });

  it("preserves prior mergeHistory and sets mergeHistoryError when the read rejects", () => {
    const session = beginPublishedRepoSession();
    const state = {
      summary: { path: "/repo", headBranch: "main", headOid: "a".repeat(40) },
      worktrees: [],
      stashes: [],
      stashesTruncated: false,
      forge: null,
      remotes: [],
      remoteTags: [],
      operation: null,
      operationAdvisory: null,
      selectedFile: null,
      wipSelected: false,
      fileView: null,
      unavailableSections: {},
      mergeHistory: PRIOR_HISTORY,
      mergeHistoryError: null,
    } as unknown as RepoState;
    const set = vi.fn() as unknown as RepoSet;
    const get = (() => state) as RepoGet;
    const graphGen = graphRequests.claim();
    const metadataOwner = { path: "/repo", session, generation: metadataRequests.claim() };
    const worktreeOwner = { path: "/repo", session, generation: worktreeRequests.claim() };
    const remotesOwner = { path: "/repo", session, generation: remotesRequests.claim() };

    const changes = {
      staged: [],
      unstaged: [],
      conflicted: [],
      advanced: emptyAdvancedState,
    };

    const plan = planRefreshPublication(
      set,
      get,
      { path: "/repo", headBranch: "main", headOid: "a".repeat(40) },
      {
        generation: graphGen,
        session,
        entryIntent: 0,
        metadataOwner,
        worktreeOwner,
        remotesOwner,
        branchesResult: { status: "fulfilled", value: [] },
        changesResult: { status: "fulfilled", value: changes },
        changes,
        branches: [],
        forge: { status: "fulfilled", value: { hasRemote: false } as never },
        worktrees: { status: "fulfilled", value: [] },
        stashes: { status: "fulfilled", value: { entries: [], truncated: false } },
        remotes: { status: "fulfilled", value: [] },
        opStatus: { status: "fulfilled", value: { kind: "none" } as never },
        mergeHistory: { status: "rejected", reason: new Error("reflog corrupted") },
        metadataFailure: { transitioned: false, owns: false },
        worktreeFailure: { transitioned: false, owns: false },
        graphFailure: { transitioned: false, owns: false },
      },
    );

    expect(plan.secondaryPatch.mergeHistory).toEqual(PRIOR_HISTORY);
    expect(String(plan.secondaryPatch.mergeHistoryError)).toContain("reflog corrupted");
  });

  it("clears prior mergeHistory on read failure when branch or HEAD moved", () => {
    const changes = {
      staged: [],
      unstaged: [],
      conflicted: [],
      advanced: emptyAdvancedState,
    };

    for (const nextSummary of [
      { path: "/repo", headBranch: "other", headOid: "a".repeat(40) },
      { path: "/repo", headBranch: "main", headOid: "c".repeat(40) },
    ]) {
      const session = beginPublishedRepoSession();
      const state = {
        summary: { path: "/repo", headBranch: "main", headOid: "a".repeat(40) },
        worktrees: [],
        stashes: [],
        stashesTruncated: false,
        forge: null,
        remotes: [],
        remoteTags: [],
        operation: null,
        operationAdvisory: null,
        selectedFile: null,
        wipSelected: false,
        fileView: null,
        unavailableSections: {},
        mergeHistory: PRIOR_HISTORY,
        mergeHistoryError: null,
      } as unknown as RepoState;
      const set = vi.fn() as unknown as RepoSet;
      const get = (() => state) as RepoGet;
      const graphGen = graphRequests.claim();
      const metadataOwner = { path: "/repo", session, generation: metadataRequests.claim() };
      const worktreeOwner = { path: "/repo", session, generation: worktreeRequests.claim() };
      const remotesOwner = { path: "/repo", session, generation: remotesRequests.claim() };

      const plan = planRefreshPublication(set, get, nextSummary, {
        generation: graphGen,
        session,
        entryIntent: 0,
        metadataOwner,
        worktreeOwner,
        remotesOwner,
        branchesResult: { status: "fulfilled", value: [] },
        changesResult: { status: "fulfilled", value: changes },
        changes,
        branches: [],
        forge: { status: "fulfilled", value: { hasRemote: false } as never },
        worktrees: { status: "fulfilled", value: [] },
        stashes: { status: "fulfilled", value: { entries: [], truncated: false } },
        remotes: { status: "fulfilled", value: [] },
        opStatus: { status: "fulfilled", value: { kind: "none" } as never },
        mergeHistory: { status: "rejected", reason: new Error("reflog read failed") },
        metadataFailure: { transitioned: false, owns: false },
        worktreeFailure: { transitioned: false, owns: false },
        graphFailure: { transitioned: false, owns: false },
      });

      expect(plan.secondaryPatch.mergeHistory).toBeNull();
      expect(String(plan.secondaryPatch.mergeHistoryError)).toContain("reflog read failed");
    }
  });
});
