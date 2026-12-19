import { describe, expect, it } from "vitest";
import {
  MergeStepKind,
  MergeStepStatus,
  type MergeHistory,
  type MergeHistoryStep,
  type RepoSummary,
} from "@/lib/api";
import { deriveMergeHistoryView, needsConfirmForStep } from "./model";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

function makeSummary(overrides: Partial<RepoSummary> = {}): RepoSummary {
  return {
    path: "/repo",
    name: "repo",
    headBranch: "main",
    headOid: A,
    detached: false,
    unborn: false,
    isWorktree: false,
    mainPath: null,
    workdir: "/repo",
    ...overrides,
  } as RepoSummary;
}

function makeStep(overrides: Partial<MergeHistoryStep> = {}): MergeHistoryStep {
  return {
    beforeOid: B,
    afterOid: A,
    beforeShort: "bbbbbbb",
    afterShort: "aaaaaaa",
    source: "feature",
    kind: MergeStepKind.MergeCommit,
    status: MergeStepStatus.Active,
    timestamp: 1700000000,
    beforeAvailable: true,
    afterAvailable: true,
    ...overrides,
  };
}

function makeHistory(overrides: Partial<MergeHistory> = {}): MergeHistory {
  return {
    branch: "main",
    headOid: A,
    steps: [makeStep()],
    backIndex: 0,
    forwardIndex: null,
    forwardBlockedByGc: false,
    backRequiresConfirm: false,
    truncated: false,
    ...overrides,
  };
}

describe("mergeHistory model", () => {
  it("enables Back with exact source, branch, and short OID tooltip when available", () => {
    const view = deriveMergeHistoryView({
      summary: makeSummary(),
      mergeHistory: makeHistory(),
      mergeHistoryError: null,
      hasOperation: false,
      loading: false,
    });
    expect(view.hasActionableStep).toBe(true);
    expect(view.canBack).toBe(true);
    expect(view.canForward).toBe(false);
    expect(view.backTooltip).toContain("feature");
    expect(view.backTooltip).toContain("main");
    expect(view.backTooltip).toContain("bbbbbbb");
    expect(view.forwardTooltip).toMatch(/redo/i);
  });

  it("disables actions and explains detached HEAD, unborn branch, conflict, and GC", () => {
    const detached = deriveMergeHistoryView({
      summary: makeSummary({ headBranch: null, detached: true }),
      mergeHistory: makeHistory(),
      mergeHistoryError: null,
      hasOperation: false,
      loading: false,
    });
    expect(detached.hasActionableStep).toBe(false);
    expect(detached.backTooltip).toMatch(/detached/i);

    const unborn = deriveMergeHistoryView({
      summary: makeSummary({ headBranch: "main", headOid: null, unborn: true }),
      mergeHistory: null,
      mergeHistoryError: null,
      hasOperation: false,
      loading: false,
    });
    expect(unborn.backTooltip).toMatch(/no commits/i);

    const gc = deriveMergeHistoryView({
      summary: makeSummary(),
      mergeHistory: makeHistory({
        backIndex: null,
        forwardIndex: null,
        forwardBlockedByGc: true,
        steps: [makeStep({ status: MergeStepStatus.Undone, afterAvailable: false })],
      }),
      mergeHistoryError: null,
      hasOperation: false,
      loading: false,
    });
    expect(gc.canForward).toBe(false);
    expect(gc.forwardTooltip).toMatch(/no longer/i);
    expect(gc.steps[0].actionable).toBe(false);
    expect(gc.steps[0].unavailableReason).toContain("aaaaaaa");

    const conflict = deriveMergeHistoryView({
      summary: makeSummary(),
      mergeHistory: makeHistory(),
      mergeHistoryError: null,
      hasOperation: true,
      loading: false,
    });
    expect(conflict.hasActionableStep).toBe(false);
    expect(conflict.backTooltip).toMatch(/conflict/i);
  });

  it("disables actions and hides rows when cached mergeHistory does not match current branch or HEAD", () => {
    const wrongBranch = deriveMergeHistoryView({
      summary: makeSummary({ headBranch: "other", headOid: A }),
      mergeHistory: makeHistory({ branch: "main", headOid: A }),
      mergeHistoryError: "reflog read failed",
      hasOperation: false,
      loading: false,
    });
    expect(wrongBranch.hasActionableStep).toBe(false);
    expect(wrongBranch.canBack).toBe(false);
    expect(wrongBranch.canForward).toBe(false);
    expect(wrongBranch.steps).toEqual([]);
    expect(wrongBranch.backTooltip).toMatch(/could not read/i);

    const wrongHead = deriveMergeHistoryView({
      summary: makeSummary({ headBranch: "main", headOid: C }),
      mergeHistory: makeHistory({ branch: "main", headOid: A }),
      mergeHistoryError: null,
      hasOperation: false,
      loading: false,
    });
    expect(wrongHead.hasActionableStep).toBe(false);
    expect(wrongHead.steps).toEqual([]);
    expect(wrongHead.emptyMessage).toMatch(/no local merges/i);
  });

  it("requires confirmation for tracked dirty worktrees or non-adjacent HEAD positions", () => {
    const step = makeStep({ beforeOid: B, afterOid: A });
    expect(needsConfirmForStep(step, "back", A, false)).toBe(false);
    expect(needsConfirmForStep(step, "back", A, true)).toBe(true);
    expect(needsConfirmForStep(step, "back", C, false)).toBe(true);
    expect(needsConfirmForStep(step, "forward", B, false)).toBe(false);
    expect(needsConfirmForStep(step, "forward", C, false)).toBe(true);
  });
});
