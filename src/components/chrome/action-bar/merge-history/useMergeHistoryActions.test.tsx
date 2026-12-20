// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MergeStepKind,
  MergeStepStatus,
  type MergeHistory,
  type MergeHistoryStep,
  type RepoSummary,
  type ResetPreview,
  type WorkingChanges,
} from "@/lib/api";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { useNotifications } from "@/store/notifications";
import { useRepo } from "@/store/repo";
import { beginPublishedRepoSession } from "@/store/repoRequests";
import { useUi } from "@/store/ui";
import { useMergeHistoryActions } from "./useMergeHistoryActions";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

const SUMMARY: RepoSummary = {
  path: "/repo",
  workdir: "/repo",
  headBranch: "main",
  headOid: A,
  detached: false,
  unborn: false,
  isWorktree: false,
};

const CLEAN: WorkingChanges = {
  staged: [],
  unstaged: [],
  conflicted: [],
  advanced: emptyAdvancedState,
};

const DIRTY: WorkingChanges = {
  staged: [],
  unstaged: [{ path: "a.ts", status: "M", add: 1, del: 0, binary: false }],
  conflicted: [],
  advanced: emptyAdvancedState,
};

const STEP: MergeHistoryStep = {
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
};

const HISTORY: MergeHistory = {
  branch: "main",
  headOid: A,
  steps: [STEP],
  backIndex: 0,
  forwardIndex: null,
  forwardBlockedByGc: false,
  backRequiresConfirm: false,
  truncated: false,
};

const PREVIEW: ResetPreview = {
  summary: "Hard reset main to bbbbbbb",
  details: ["1 file changed"],
  warnings: [],
  targetOid: B,
  expectedSourceOid: A,
  expectedState: "v2:state",
  expectedHeadBranch: "main",
  expectedHeadOid: A,
};

describe("useMergeHistoryActions", () => {
  const stepMergeHistory = vi.fn();
  const previewMergeReset = vi.fn();
  const resetBranchTo = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    beginPublishedRepoSession();
    useNotifications.setState({ toasts: [] });
    useUi.setState({ confirm: null, showToast });
    useRepo.setState({
      summary: SUMMARY,
      mergeHistory: HISTORY,
      mergeHistoryError: null,
      operation: null,
      changes: CLEAN,
      loading: false,
      stepMergeHistory,
      previewMergeReset,
      resetBranchTo,
    });
  });

  it("steps cleanly on Back, shows inverse Forward toast, and guards toast action on repo switch", async () => {
    stepMergeHistory.mockResolvedValue({ status: "applied", output: "" });
    const { result } = renderHook(() => useMergeHistoryActions());

    act(() => {
      result.current.runMergeBack();
    });

    await waitFor(() => {
      expect(stepMergeHistory).toHaveBeenCalledWith(B, "back");
      expect(useNotifications.getState().toasts).toHaveLength(1);
    });

    const toast = useNotifications.getState().toasts[0];
    expect(toast.kind).toBe("success");
    expect(toast.title).toContain("feature");
    expect(toast.actions?.[0]?.label).toMatch(/Redo merge/i);

    // Clicking the toast action while on a different repo must be a no-op.
    act(() => {
      useRepo.setState({ summary: { ...SUMMARY, path: "/other" } });
    });
    act(() => {
      toast.actions?.[0]?.onClick();
    });
    expect(stepMergeHistory).toHaveBeenCalledTimes(1);

    // Back on the origin repo, clicking the inverse action steps Forward.
    act(() => {
      useRepo.setState({ summary: { ...SUMMARY, headOid: B } });
    });
    act(() => {
      toast.actions?.[0]?.onClick();
    });
    await waitFor(() => {
      expect(stepMergeHistory).toHaveBeenCalledWith(A, "forward");
    });
  });

  it("falls back to preview confirm when backend reports needsConfirmation", async () => {
    stepMergeHistory
      .mockResolvedValueOnce({
        status: "needsConfirmation",
        reason: "dirtyWorktree",
      })
      .mockResolvedValueOnce({ status: "applied", output: "" });
    previewMergeReset.mockResolvedValueOnce(PREVIEW);
    const { result } = renderHook(() => useMergeHistoryActions());

    act(() => {
      result.current.runMergeBack();
    });

    await waitFor(() => {
      expect(previewMergeReset).toHaveBeenCalledWith(B, "main");
      expect(useUi.getState().confirm).not.toBeNull();
    });
    expect(stepMergeHistory).toHaveBeenCalledTimes(1);

    act(() => {
      useUi.getState().confirm?.onConfirm();
    });

    await waitFor(() => {
      expect(stepMergeHistory).toHaveBeenLastCalledWith(B, "back", PREVIEW.expectedState);
      expect(resetBranchTo).not.toHaveBeenCalled();
      expect(useNotifications.getState().toasts).toHaveLength(1);
    });
  });

  it("refuses confirmed fallback when an operation becomes active before confirm", async () => {
    stepMergeHistory.mockResolvedValueOnce({
      status: "needsConfirmation",
      reason: "dirtyWorktree",
    });
    previewMergeReset.mockResolvedValueOnce(PREVIEW);
    const { result } = renderHook(() => useMergeHistoryActions());

    act(() => {
      result.current.runMergeBack();
    });

    await waitFor(() => {
      expect(useUi.getState().confirm).not.toBeNull();
    });
    stepMergeHistory.mockClear();

    act(() => {
      useRepo.setState({
        operation: { kind: "merge", conflictedFiles: [], advisory: "" } as never,
      });
    });
    act(() => {
      useUi.getState().confirm?.onConfirm();
    });

    expect(stepMergeHistory).not.toHaveBeenCalled();
    expect(resetBranchTo).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenLastCalledWith(expect.stringMatching(/conflict/i), "error");
  });

  it("routes dirty worktrees and non-adjacent jumps straight to preview confirm", async () => {
    previewMergeReset.mockResolvedValue(PREVIEW);
    useRepo.setState({ changes: DIRTY });
    const { result } = renderHook(() => useMergeHistoryActions());

    act(() => {
      result.current.runMergeBack();
    });

    await waitFor(() => {
      expect(previewMergeReset).toHaveBeenCalledWith(B, "main");
      expect(useUi.getState().confirm).not.toBeNull();
    });
    expect(stepMergeHistory).not.toHaveBeenCalled();

    // Non-adjacent jump on a clean tree also opens preview confirm.
    previewMergeReset.mockClear();
    useUi.setState({ confirm: null });
    useRepo.setState({ changes: CLEAN, summary: { ...SUMMARY, headOid: C } });

    act(() => {
      result.current.jumpToStep(STEP, true);
    });

    await waitFor(() => {
      expect(previewMergeReset).toHaveBeenCalledWith(B, "main");
    });
    expect(stepMergeHistory).not.toHaveBeenCalled();
  });

  it("shows an error toast when stepMergeHistory rejects", async () => {
    stepMergeHistory.mockRejectedValueOnce(new Error("reflog stale"));
    const { result } = renderHook(() => useMergeHistoryActions());

    act(() => {
      result.current.runMergeBack();
    });

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(expect.any(Error), "error");
    });
    expect(useNotifications.getState().toasts).toHaveLength(0);
  });

  it("rejects inverse toast action if another branch sharing the same tip, a moved HEAD, or a conflict is active", async () => {
    stepMergeHistory.mockResolvedValueOnce({ status: "applied", output: "" });
    const { result } = renderHook(() => useMergeHistoryActions());

    act(() => {
      result.current.runMergeBack();
    });

    await waitFor(() => {
      expect(useNotifications.getState().toasts).toHaveLength(1);
    });
    const toast = useNotifications.getState().toasts[0];
    stepMergeHistory.mockClear();

    // Another branch pointing at the exact same pre-merge OID B.
    act(() => {
      useRepo.setState({ summary: { ...SUMMARY, headBranch: "other", headOid: B } });
    });
    act(() => {
      toast.actions?.[0]?.onClick();
    });
    expect(stepMergeHistory).not.toHaveBeenCalled();
    expect(previewMergeReset).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenLastCalledWith(expect.stringMatching(/changed/i), "error");

    // Same branch, moved to a different commit C.
    act(() => {
      useRepo.setState({ summary: { ...SUMMARY, headBranch: "main", headOid: C } });
    });
    act(() => {
      toast.actions?.[0]?.onClick();
    });
    expect(stepMergeHistory).not.toHaveBeenCalled();
    expect(previewMergeReset).not.toHaveBeenCalled();

    // Active conflict operation on main at B.
    act(() => {
      useRepo.setState({
        summary: { ...SUMMARY, headBranch: "main", headOid: B },
        operation: { kind: "merge", conflictedFiles: ["a.ts"], advisory: "" } as never,
      });
    });
    act(() => {
      toast.actions?.[0]?.onClick();
    });
    expect(stepMergeHistory).not.toHaveBeenCalled();
    expect(previewMergeReset).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenLastCalledWith(expect.stringMatching(/conflict/i), "error");
  });

  it("ignores delayed needsConfirmation response after switching repositories", async () => {
    let resolveStep!: (value: { status: "needsConfirmation"; reason: "dirtyWorktree" }) => void;
    stepMergeHistory.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveStep = resolve;
      }),
    );
    const { result } = renderHook(() => useMergeHistoryActions());

    act(() => {
      result.current.runMergeBack();
    });

    // Switch to another clone with identical branch name and HEAD OID.
    act(() => {
      beginPublishedRepoSession();
      useRepo.setState({ summary: { ...SUMMARY, path: "/other-clone" } });
    });

    await act(async () => {
      resolveStep({ status: "needsConfirmation", reason: "dirtyWorktree" });
    });

    expect(previewMergeReset).not.toHaveBeenCalled();
    expect(useUi.getState().confirm).toBeNull();
  });

  it("attempts direct backend step when only unrelated untracked files exist, and falls back on obstruction", async () => {
    const untrackedOnly: WorkingChanges = {
      staged: [],
      unstaged: [{ path: "notes.tmp", status: "U", add: 0, del: 0, binary: false }],
      conflicted: [],
      advanced: emptyAdvancedState,
    };
    useRepo.setState({ changes: untrackedOnly });
    stepMergeHistory.mockResolvedValueOnce({ status: "applied", output: "" });
    const { result } = renderHook(() => useMergeHistoryActions());

    act(() => {
      result.current.runMergeBack();
    });

    await waitFor(() => {
      expect(stepMergeHistory).toHaveBeenCalledWith(B, "back");
      expect(useNotifications.getState().toasts).toHaveLength(1);
    });
    expect(previewMergeReset).not.toHaveBeenCalled();

    // When backend reports untrackedObstructions, open fallback confirmation.
    stepMergeHistory.mockResolvedValueOnce({
      status: "needsConfirmation",
      reason: "untrackedObstructions",
    });
    previewMergeReset.mockResolvedValueOnce(PREVIEW);

    act(() => {
      result.current.runMergeBack();
    });

    await waitFor(() => {
      expect(previewMergeReset).toHaveBeenCalledWith(B, "main");
      expect(useUi.getState().confirm).not.toBeNull();
    });
  });
});
