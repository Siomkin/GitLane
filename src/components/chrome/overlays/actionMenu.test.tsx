import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRepo } from "@/store/repo";
import { useUi, MenuKind } from "@/store/ui";
import { resolveText } from "@/lib/i18n";
import { useNotifications } from "@/store/notifications";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { ActionMenu } from "./menus";

// useBranchFastForwardProbe calls `api.canFastForward` (→ invoke) while a branch
// other than HEAD is selected, so the IPC boundary must be mocked. Reject
// any other command so a stray invoke fails loudly instead of silently resolving.
const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

// Captured before any test mutates store actions, so beforeEach can restore the
// real actions after a test swaps in a spy (Zustand setState merges, so a mocked
// action would otherwise leak into later tests — and into later test files, since
// the store is a shared singleton with no global reset).
const realRemoveBranch = useRepo.getState().removeBranch;
const realCreateWorktreeAt = useRepo.getState().createWorktreeAt;
const realPublishBranch = useRepo.getState().publishBranch;
const realMoveBranchToWorktree = useRepo.getState().moveBranchToWorktree;
const realDeleteBranchWithWorktree = useRepo.getState().deleteBranchWithWorktree;
const realRemoveWorktree = useRepo.getState().removeWorktree;
const realOpenWorktree = useRepo.getState().openWorktree;
const realOpenCompare = useRepo.getState().openCompare;
const realCheckoutBranch = useRepo.getState().checkoutBranch;
const realCheckoutRemoteBranch = useRepo.getState().checkoutRemoteBranch;
const realRebaseOnto = useRepo.getState().rebaseOnto;
const realResetBranchTo = useRepo.getState().resetBranchTo;
const realMergeInto = useRepo.getState().mergeInto;
const realForcePush = useRepo.getState().forcePush;
const realRevertCommit = useRepo.getState().revertCommit;

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "can_fast_forward") return Promise.resolve(false);
    // GL-296: the removal confirm probes the worktree first; default to clean
    // so only the tests that care about dirtiness opt into it.
    if (cmd === "worktree_dirty_state") return Promise.resolve({ modified: 0, untracked: 0 });
    if (cmd === "preview_remove_worktree") {
      return Promise.resolve({
        summary: "Impact summary",
        details: ["Affected path"],
        warnings: ["Recovery warning"],
        requiresForce: false,
        locked: false,
        dirty: false,
        ignoredOnly: false,
        expectedState: "worktree-removal-lease-v1",
      });
    }
    if (cmd.startsWith("preview_")) {
      return Promise.resolve({
        summary: "Impact summary",
        details: ["Affected path"],
        warnings: ["Recovery warning"],
        expectedOid: "branch-preview-oid",
        expectedState: "discard-all-state-v1",
        expectedHeadBranch: "main",
        expectedHeadOid: "head",
        targetOid: "target-preview-oid",
        expectedSourceOid: "source-preview-oid",
      });
    }
    return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
  });
  useRepo.setState({
    changes: { staged: [], unstaged: [], conflicted: [], advanced: emptyAdvancedState },
    summary: null,
    branches: [],
    worktrees: [],
    selectedCommits: [],
    checkoutPending: {},
    removeBranch: realRemoveBranch,
    createWorktreeAt: realCreateWorktreeAt,
    publishBranch: realPublishBranch,
    moveBranchToWorktree: realMoveBranchToWorktree,
    deleteBranchWithWorktree: realDeleteBranchWithWorktree,
    removeWorktree: realRemoveWorktree,
    openWorktree: realOpenWorktree,
    openCompare: realOpenCompare,
    checkoutBranch: realCheckoutBranch,
    checkoutRemoteBranch: realCheckoutRemoteBranch,
    rebaseOnto: realRebaseOnto,
    resetBranchTo: realResetBranchTo,
    mergeInto: realMergeInto,
    forcePush: realForcePush,
    revertCommit: realRevertCommit,
  });
  useUi.setState({
    menu: null,
    confirm: null,
    prompt: null,
    deleteWorktree: null,
    createBranchOpen: false,
    createBranchStart: null,
    aiActions: null,
  });
  useNotifications.setState({ toasts: [] });
});

const localBranch = (name: string) => ({
  name,
  kind: "local" as const,
  target: "abc1234",
  isHead: false,
  upstream: null,
  remote: null,
});

const remoteBranch = (name: string) => ({
  name,
  kind: "remote" as const,
  target: "abc1234",
  isHead: false,
  upstream: null,
  // Backend attributes each remote branch to its remote; the delete-on-remote
  // action reads this rather than splitting the name on the first `/`.
  remote: name.split("/")[0],
});

describe("ActionMenu", () => {
  const localSummary = {
    path: "/work/repo",
    workdir: "/work/repo",
    headBranch: "main",
    headOid: "head",
    detached: false,
    unborn: false,
    isWorktree: false,
  };

  const openActionMenu = (fromName: string, toName: string) =>
    useUi.setState({
      menu: { kind: MenuKind.Action, state: {
        x: 10,
        y: 10,
        from: { name: fromName, kind: "local" },
        to: { kind: "local", name: toName },
      } },
    });

  // Rebases always confirm the immutable source/target pair. The backend owns
  // the source checkout in the same git process, so a previously active branch
  // cannot become the accidental rebase actor between two IPC calls.
  it("rebase-source confirms the exact pair and sends both operands atomically", async () => {
    const checkoutBranch = vi.fn().mockResolvedValue(undefined);
    const rebaseOnto = vi.fn().mockResolvedValue("Rebased onto main");
    useRepo.setState({
      summary: localSummary,
      branches: [localBranch("feature"), localBranch("main")],
      checkoutBranch,
      rebaseOnto,
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    // The accessible name is prefixed by the icon glyph and suffixed by the
    // `sub` line, so match the label substring rather than anchoring.
    fireEvent.click(screen.getByRole("menuitem", { name: /Rebase feature onto main/ }));

    // Nothing ran yet — the confirm names the branch, prerequisite, and target.
    const confirm = useUi.getState().confirm;
    expect(confirm).not.toBeNull();
    expect(resolveText(confirm!.title)).toBe("Rebase branch?");
    expect(confirm!.facts?.map((f) => ({ ...f, label: resolveText(f.label) }))).toEqual([
      { label: "1. Check out", value: "feature", kind: "ref" },
      { label: "2. Replay its commits onto", value: "main", kind: "ref" },
    ]);
    expect(resolveText(confirm!.confirmLabel!)).toBe("Check out and rebase");
    expect(checkoutBranch).not.toHaveBeenCalled();
    expect(rebaseOnto).not.toHaveBeenCalled();

    confirm!.onConfirm();
    await waitFor(() => expect(rebaseOnto).toHaveBeenCalledWith("feature", "main"));
    expect(checkoutBranch).not.toHaveBeenCalled();
  });

  it("still confirms the exact pair when the rebased branch is already checked out", async () => {
    const checkoutBranch = vi.fn().mockResolvedValue(undefined);
    const rebaseOnto = vi.fn().mockResolvedValue("Rebased onto main");
    useRepo.setState({
      // feature is HEAD → no branch switch is needed, but rebase still confirms.
      summary: { ...localSummary, headBranch: "feature" },
      branches: [localBranch("feature"), localBranch("main")],
      checkoutBranch,
      rebaseOnto,
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: /Rebase feature onto main/ }));
    const confirm = useUi.getState().confirm;
    expect(confirm).not.toBeNull();
    expect(resolveText(confirm!.title)).toBe("Rebase branch?");
    expect(resolveText(confirm!.confirmLabel!)).toBe("Rebase");
    confirm!.onConfirm();
    await waitFor(() => expect(rebaseOnto).toHaveBeenCalledWith("feature", "main"));
    expect(checkoutBranch).not.toHaveBeenCalled();
  });

  it("merge-target asks to approve the implicit checkout of the drop target", async () => {
    const mergeInto = vi.fn().mockResolvedValue("Merged feature into main");
    useRepo.setState({
      // HEAD is elsewhere, so merging into main first checks main out.
      summary: { ...localSummary, headBranch: "feature" },
      branches: [localBranch("feature"), localBranch("main")],
      mergeInto,
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: /Merge feature into main/ }));
    const confirm = useUi.getState().confirm;
    expect(confirm).not.toBeNull();
    expect(resolveText(confirm!.title)).toBe("Check out branch?");
    expect(confirm!.facts?.map((f) => ({ ...f, label: resolveText(f.label) }))).toEqual([
      { label: "Check out", value: "main", kind: "ref" },
    ]);
    expect(resolveText(confirm!.confirmLabel!)).toBe("Check out and merge");
    expect(mergeInto).not.toHaveBeenCalled();

    confirm!.onConfirm();
    await waitFor(() => expect(mergeInto).toHaveBeenCalledWith("feature", "main"));
  });

  it("merges without a popup when the drop target is already checked out", async () => {
    const mergeInto = vi.fn().mockResolvedValue("Merged feature into main");
    useRepo.setState({
      summary: localSummary, // headBranch: "main" — the merge target
      branches: [localBranch("feature"), localBranch("main")],
      mergeInto,
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: /Merge feature into main/ }));
    expect(useUi.getState().confirm).toBeNull();
    await waitFor(() => expect(mergeInto).toHaveBeenCalledWith("feature", "main"));
  });

  it("dragging a local branch onto a local branch never offers the reverse direction", () => {
    useRepo.setState({
      summary: localSummary,
      branches: [localBranch("feature"), localBranch("main")],
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    // feature is the actor; main (the target) is never the one rebased/reset.
    expect(screen.getByRole("menuitem", { name: /Rebase feature onto main/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Reset feature to main/ })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Rebase main onto feature/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Reset main to feature/ })).not.toBeInTheDocument();
  });

  it("names both refs once in the header and keeps rows verb-only", async () => {
    const long = "feature/APP-1881-payments-provider-migration-backoff-v2";
    invokeMock.mockImplementation((cmd: string, args: { from: string; to: string }) =>
      // The dragged branch can fast-forward to main (main is its descendant).
      cmd === "can_fast_forward"
        ? Promise.resolve(args.from === "main" && args.to === "abc1234")
        : Promise.reject(new Error(`unexpected invoke: ${cmd}`)),
    );
    useRepo.setState({ summary: localSummary, branches: [localBranch(long)] });
    openActionMenu(long, "main");
    render(<ActionMenu />);

    const ff = await screen.findByRole("menuitem", { name: `Fast-forward ${long} to main` });
    expect(ff).toHaveTextContent("Fast-forwardAdvance dragged branch, no merge");
    const chip = screen.getByTitle(long);
    // CSS cuts the head; the last 16 characters never shrink.
    expect(screen.getByText("ation-backoff-v2")).toHaveClass("flex-none");
    expect(chip).toHaveTextContent(long);
    expect(screen.getByTitle("main")).toHaveTextContent("main");
    const merge = screen.getByRole("menuitem", { name: `Merge ${long} into main` });
    expect(merge).toHaveTextContent("MergeMerge commit on the target");
    expect(merge).not.toHaveTextContent(long);
  });

  it("never offers the target-moving fast-forward on a local drag, even when it's possible", async () => {
    // The target (main) *could* fast-forward to the dragged branch (feature),
    // but on a local drag only the dragged branch moves — so the reverse FF must
    // not appear, and the wasted probe for it isn't even issued.
    invokeMock.mockImplementation((cmd: string, args: { from: string; to: string }) => {
      if (cmd === "can_fast_forward") {
        // Reverse direction (advance main to feature) would be offered if read.
        if (args.from === "feature" && args.to === "main") return Promise.resolve(true);
        return Promise.resolve(false);
      }
      return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
    });
    useRepo.setState({
      summary: localSummary,
      branches: [localBranch("feature"), localBranch("main")],
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    await waitFor(() =>
      expect(screen.getByRole("menuitem", { name: /Rebase feature onto main/ })).toBeInTheDocument(),
    );
    expect(screen.queryByRole("menuitem", { name: /Fast-forward main to feature/ })).not.toBeInTheDocument();
    // The reverse-direction probe (from=feature,to=main) is never issued.
    expect(invokeMock).not.toHaveBeenCalledWith(
      "can_fast_forward",
      expect.objectContaining({ from: "feature", to: "main" }),
    );
  });

  // The reset verb row expands into the shared soft/mixed/hard rows (GL-695);
  // every mode test clicks through the expansion, exactly as the user would.
  const expandReset = () => {
    fireEvent.click(screen.getByRole("menuitem", { name: /Reset feature to main/ }));
    // The expansion is the right-click menu's Reset submenu, verbatim.
    expect(screen.getByRole("menuitem", { name: "Soft — keep changes staged" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Mixed — keep changes unstaged" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Hard — discard changes" })).toBeInTheDocument();
    // Nothing runs until a mode is picked.
    expect(useUi.getState().confirm).toBeNull();
    expect(invokeMock).not.toHaveBeenCalledWith("preview_reset", expect.anything());
  };

  it("reset-source previews then resets the dragged branch to the drop target on confirm", async () => {
    const checkoutBranch = vi.fn().mockResolvedValue(undefined);
    const resetBranchTo = vi.fn().mockResolvedValue("Reset feature to main");
    useRepo.setState({
      summary: localSummary,
      branches: [localBranch("feature"), localBranch("main")],
      checkoutBranch,
      resetBranchTo,
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    expandReset();
    fireEvent.click(screen.getByRole("menuitem", { name: "Mixed — keep changes unstaged" }));

    // Preview is anchored on the branch being reset (feature), not HEAD.
    await waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    expect(invokeMock).toHaveBeenCalledWith(
      "preview_reset",
      expect.objectContaining({ target: "main", mode: "mixed", source: "feature" }),
    );
    // HEAD is main, so the single dialog also covers the checkout prerequisite
    // (GL-217) — no second popup stacks on top of the preview confirm.
    const fact0 = useUi.getState().confirm!.facts?.[0];
    expect(fact0 && { ...fact0, label: resolveText(fact0.label) }).toEqual({
      label: "1. Check out",
      value: "feature",
      kind: "ref",
    });
    // The confirm copy is the right-click submenu's, verbatim (ADR 0004).
    expect(resolveText(useUi.getState().confirm!.title)).toBe("Reset feature to main?");
    expect(resolveText(useUi.getState().confirm!.confirmLabel!)).toBe("Reset (mixed)");

    useUi.getState().confirm!.onConfirm();
    await waitFor(() =>
      expect(resetBranchTo).toHaveBeenCalledWith(
        "feature",
        "main",
        "mixed",
        expect.objectContaining({ targetOid: "target-preview-oid" }),
      ),
    );
    expect(checkoutBranch).not.toHaveBeenCalled();
  });

  it("starts collapsed when a new drop replaces a menu whose reset was expanded", () => {
    useRepo.setState({
      summary: localSummary,
      branches: [localBranch("feature"), localBranch("main")],
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);
    expandReset();

    act(() => openActionMenu("feature", "main"));

    expect(screen.getByRole("menuitem", { name: /Reset feature to main/ })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Soft — keep changes staged" })).not.toBeInTheDocument();
  });

  it("expands the reset verb into the right-click submenu's three modes and collapses on re-click", () => {
    useRepo.setState({
      summary: localSummary,
      branches: [localBranch("feature"), localBranch("main")],
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    // Collapsed at first — dropping never runs a reset on its own.
    expect(screen.queryByRole("menuitem", { name: "Soft — keep changes staged" })).not.toBeInTheDocument();
    expandReset();

    // Same expander again collapses the rows without acting.
    fireEvent.click(screen.getByRole("menuitem", { name: /Reset feature to main/ }));
    expect(screen.queryByRole("menuitem", { name: "Soft — keep changes staged" })).not.toBeInTheDocument();
    expect(useUi.getState().confirm).toBeNull();
    expect(invokeMock).not.toHaveBeenCalledWith("preview_reset", expect.anything());
  });

  it("dismisses the reset expansion without acting — a pure no-op", () => {
    const resetBranchTo = vi.fn().mockResolvedValue("Reset");
    useRepo.setState({
      summary: localSummary,
      branches: [localBranch("feature"), localBranch("main")],
      resetBranchTo,
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    expandReset();
    fireEvent.keyDown(document, { key: "Escape" });

    // Menu gone, no preview, no confirm, no write.
    expect(useUi.getState().menu).toBeNull();
    expect(useUi.getState().confirm).toBeNull();
    expect(invokeMock).not.toHaveBeenCalledWith("preview_reset", expect.anything());
    expect(resetBranchTo).not.toHaveBeenCalled();
  });

  it.each([
    { mode: "soft", row: "Soft — keep changes staged", message: "Soft reset — changes are kept staged.", confirm: "Reset (soft)" },
    { mode: "hard", row: "Hard — discard changes", message: "Hard reset — all uncommitted working-tree changes will be permanently discarded.", confirm: "Reset (hard)" },
  ] as const)("$mode reset walks the same confirm flow as the right-click menu", async ({ mode, row, message, confirm }) => {
    const resetBranchTo = vi.fn().mockResolvedValue("Reset feature to main");
    useRepo.setState({
      // feature is HEAD — no checkout prerequisite, so the dialog is exactly
      // the right-click submenu's.
      summary: { ...localSummary, headBranch: "feature" },
      branches: [localBranch("feature"), localBranch("main")],
      resetBranchTo,
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    expandReset();
    fireEvent.click(screen.getByRole("menuitem", { name: row }));

    await waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    expect(invokeMock).toHaveBeenCalledWith(
      "preview_reset",
      expect.objectContaining({ target: "main", mode, source: "feature" }),
    );
    const c = useUi.getState().confirm!;
    expect(resolveText(c.title)).toBe("Reset feature to main?");
    expect(resolveText(c.message!)).toBe(message);
    expect(resolveText(c.confirmLabel!)).toBe(confirm);
    expect(c.danger).toBe(mode === "hard");
    expect(c.facts).toBeUndefined();
    c.onConfirm();
    await waitFor(() =>
      expect(resetBranchTo).toHaveBeenCalledWith("feature", "main", mode, expect.anything()),
    );
  });

  it("disables hard reset upfront when the reset branch is not HEAD", () => {
    useRepo.setState({
      // main is HEAD, feature is not checked out
      summary: localSummary,
      branches: [localBranch("feature"), localBranch("main")],
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    expandReset();
    const hardRow = screen.getByRole("menuitem", { name: "Hard — discard changes" });
    expect(hardRow).toHaveAttribute("aria-disabled", "true");
    expect(hardRow).toHaveAccessibleDescription("Check out feature first for hard reset");

    fireEvent.click(hardRow);
    // Menu stays open and no preview IPC fires.
    expect(useUi.getState().menu).not.toBeNull();
    expect(useUi.getState().confirm).toBeNull();
    expect(invokeMock).not.toHaveBeenCalledWith("preview_reset", expect.anything());
  });

  it("keeps the reset submenu expanded across background branches refreshes", () => {
    useRepo.setState({
      summary: { ...localSummary, headBranch: "feature" },
      branches: [localBranch("feature"), localBranch("main")],
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    expandReset();
    act(() => {
      useRepo.setState({
        branches: [localBranch("feature"), localBranch("main"), localBranch("other")],
      });
    });

    expect(screen.getByRole("menuitem", { name: "Soft — keep changes staged" })).toBeInTheDocument();
  });

  it("hides the reset submenu if the branch becomes held in another worktree while expanded", () => {
    useRepo.setState({
      summary: localSummary,
      branches: [localBranch("feature"), localBranch("main")],
      worktrees: [{ name: "repo", path: "/repo", branch: "main", head: "a1", isMain: true, bare: false, locked: false, prunable: false }],
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    expandReset();
    act(() => {
      useRepo.setState({
        worktrees: [
          { name: "repo", path: "/repo", branch: "main", head: "a1", isMain: true, bare: false, locked: false, prunable: false },
          { name: "repo-wt", path: "/repo-wt", branch: "feature", head: "b1", isMain: false, bare: false, locked: false, prunable: false },
        ],
      });
    });

    expect(screen.getByRole("menuitem", { name: /Reset feature to main/ })).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("menuitem", { name: "Soft — keep changes staged" })).not.toBeInTheDocument();
  });

  it("reset-target expands and anchors preview_reset on the local target when dropping a remote onto a local branch", async () => {
    const resetBranchTo = vi.fn().mockResolvedValue("Reset main to origin/feature");
    useRepo.setState({
      summary: localSummary,
      branches: [remoteBranch("origin/feature"), localBranch("main")],
      resetBranchTo,
    });
    useUi.setState({
      menu: {
        kind: MenuKind.Action,
        state: {
          x: 10,
          y: 10,
          from: { name: "origin/feature", kind: "remote" },
          to: { kind: "local", name: "main" },
        },
      },
    });
    render(<ActionMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: /Reset main to origin\/feature/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Soft — keep changes staged" }));

    await waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    expect(invokeMock).toHaveBeenCalledWith(
      "preview_reset",
      expect.objectContaining({ target: "refs/remotes/origin/feature", mode: "soft", source: "main" }),
    );
    expect(resolveText(useUi.getState().confirm!.title)).toBe("Reset main to origin/feature?");
    useUi.getState().confirm!.onConfirm();
    await waitFor(() =>
      expect(resetBranchTo).toHaveBeenCalledWith("main", "refs/remotes/origin/feature", "soft", expect.anything()),
    );
  });

  it("qualifies a remote drop target to refs/remotes so a same-named tag cannot shadow it", async () => {
    const resetBranchTo = vi.fn().mockResolvedValue("Reset feature to origin/feature");
    useRepo.setState({
      summary: { ...localSummary, headBranch: "feature" },
      branches: [localBranch("feature"), remoteBranch("origin/feature")],
      resetBranchTo,
    });
    useUi.setState({
      menu: {
        kind: MenuKind.Action,
        state: {
          x: 10,
          y: 10,
          from: { name: "feature", kind: "local" },
          to: { kind: "remote", name: "origin/feature" },
        },
      },
    });
    render(<ActionMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: /Reset feature to origin\/feature/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Hard — discard changes" }));

    await waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    expect(invokeMock).toHaveBeenCalledWith(
      "preview_reset",
      expect.objectContaining({ target: "refs/remotes/origin/feature", mode: "hard", source: "feature" }),
    );
    expect(resolveText(useUi.getState().confirm!.title)).toBe("Reset feature to origin/feature?");
  });

  it("aborts a checked-out soft reset if HEAD switches before confirm", async () => {
    const resetBranchTo = vi.fn().mockResolvedValue("Reset feature to main");
    useRepo.setState({
      summary: { ...localSummary, headBranch: "feature", headOid: "feat-oid" },
      branches: [localBranch("feature"), localBranch("main")],
      resetBranchTo,
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    expandReset();
    fireEvent.click(screen.getByRole("menuitem", { name: "Soft — keep changes staged" }));

    await waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    // No checkout step was disclosed because feature was HEAD at click time.
    expect(useUi.getState().confirm!.facts).toBeUndefined();

    // User switches branches externally while the confirm dialog is open.
    act(() => {
      useRepo.setState({
        summary: { ...localSummary, headBranch: "main", headOid: "main-oid" },
      });
    });

    useUi.getState().confirm!.onConfirm();
    expect(resetBranchTo).not.toHaveBeenCalled();
    expect(useNotifications.getState().toasts).toEqual([
      expect.objectContaining({ kind: "error", title: expect.stringMatching(/HEAD changed/) }),
    ]);
  });

  it("rebases a remote feature's local counterpart onto the drop target, not the target onto the remote", async () => {
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out feature");
    const rebaseOnto = vi.fn().mockResolvedValue("Rebased feature onto main");
    useRepo.setState({
      summary: localSummary,
      branches: [remoteBranch("origin/feature"), localBranch("main"), localBranch("feature")],
      checkoutRemoteBranch,
      rebaseOnto,
    });
    useUi.setState({
      menu: { kind: MenuKind.Action, state: {
        x: 10,
        y: 10,
        from: { name: "origin/feature", kind: "remote" },
        to: { kind: "local", name: "main" },
      } },
    });
    render(<ActionMenu />);

    expect(screen.queryByRole("menuitem", { name: /Rebase origin\/feature onto main/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Rebase main onto origin\/feature/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Reset origin\/feature to main/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: /Rebase feature onto main/ }));
    const confirm = useUi.getState().confirm;
    expect(confirm).not.toBeNull();
    expect(resolveText(confirm!.title)).toBe("Rebase branch?");
    expect(resolveText(confirm!.confirmLabel!)).toBe("Check out and rebase");
    confirm!.onConfirm();
    await waitFor(() => expect(rebaseOnto).toHaveBeenCalledWith("feature", "main"));
    expect(checkoutRemoteBranch).not.toHaveBeenCalled();
  });

  it("creates the local counterpart before rebasing when it is missing", async () => {
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out feature");
    const rebaseOnto = vi.fn().mockResolvedValue("Rebased feature onto main");
    useRepo.setState({
      summary: localSummary,
      branches: [remoteBranch("origin/feature"), localBranch("main")],
      checkoutRemoteBranch,
      rebaseOnto,
    });
    useUi.setState({
      menu: { kind: MenuKind.Action, state: {
        x: 10,
        y: 10,
        from: { name: "origin/feature", kind: "remote" },
        to: { kind: "local", name: "main" },
      } },
    });
    render(<ActionMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: /Rebase feature onto main/ }));
    const confirm = useUi.getState().confirm;
    expect(confirm).not.toBeNull();
    expect(resolveText(confirm!.title)).toBe("Rebase branch?");
    expect(confirm!.facts?.[0] && { ...confirm!.facts[0], label: resolveText(confirm!.facts[0].label) }).toEqual({
      label: "1. Check out",
      value: "feature",
      kind: "ref",
    });
    // Nothing runs until the confirm does.
    expect(checkoutRemoteBranch).not.toHaveBeenCalled();
    expect(rebaseOnto).not.toHaveBeenCalled();
    confirm!.onConfirm();
    await waitFor(() => expect(checkoutRemoteBranch).toHaveBeenCalledWith("origin", "feature"));
    await waitFor(() => expect(rebaseOnto).toHaveBeenCalledWith("feature", "main"));
  });

  it("refuses the checkout-then-rebase while another checkout runs, and never rebases", async () => {
    // The real action: its pending guard is what this test pins down.
    const rebaseOnto = vi.fn().mockResolvedValue("Rebased feature onto main");
    useRepo.setState({
      summary: localSummary,
      branches: [remoteBranch("origin/feature"), localBranch("main")],
      checkoutPending: { [localSummary.path]: { ref: "origin/develop", kind: "remote" } },
      rebaseOnto,
    });
    useUi.setState({
      menu: { kind: MenuKind.Action, state: {
        x: 10,
        y: 10,
        from: { name: "origin/feature", kind: "remote" },
        to: { kind: "local", name: "main" },
      } },
    });
    render(<ActionMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: /Rebase feature onto main/ }));
    useUi.getState().confirm!.onConfirm();

    await waitFor(() =>
      expect(useNotifications.getState().toasts).toEqual([
        expect.objectContaining({ kind: "error", title: expect.stringMatching(/already running/) }),
      ]),
    );
    expect(rebaseOnto).not.toHaveBeenCalled();
    expect(invokeMock).not.toHaveBeenCalledWith("checkout_remote_branch", expect.anything());
  });

  it("asks to check out the counterpart when HEAD is on the drop target", async () => {
    const rebaseOnto = vi.fn().mockResolvedValue("Rebased feature onto main");
    useRepo.setState({
      summary: localSummary, // headBranch: main
      branches: [remoteBranch("origin/feature"), localBranch("main"), localBranch("feature")],
      rebaseOnto,
    });
    useUi.setState({
      menu: { kind: MenuKind.Action, state: {
        x: 10,
        y: 10,
        from: { name: "origin/feature", kind: "remote" },
        to: { kind: "local", name: "main" },
      } },
    });
    render(<ActionMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: /Rebase feature onto main/ }));
    const confirm = useUi.getState().confirm;
    expect(confirm).not.toBeNull();
    expect(resolveText(confirm!.title)).toBe("Rebase branch?");
    expect(resolveText(confirm!.confirmLabel!)).toBe("Check out and rebase");
    confirm!.onConfirm();
    await waitFor(() => expect(rebaseOnto).toHaveBeenCalledWith("feature", "main"));
  });

  it("always asks before a checkout-based op when HEAD is detached", () => {
    const checkoutBranch = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({
      // Detached HEAD: any branch checkout is a real switch, so the gate shows
      // even though headBranch may still report the last branch name.
      summary: { ...localSummary, headBranch: "feature", detached: true },
      branches: [localBranch("feature"), localBranch("main")],
      checkoutBranch,
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: /Rebase feature onto main/ }));
    expect(useUi.getState().confirm).not.toBeNull();
    expect(resolveText(useUi.getState().confirm!.title)).toBe("Rebase branch?");
    expect(resolveText(useUi.getState().confirm!.confirmLabel!)).toBe("Check out and rebase");
    expect(checkoutBranch).not.toHaveBeenCalled();
  });

  // A checkout-based op (reset of the dragged branch, or merge — both check
  // out the branch they mutate) can't run when git already has that branch out in
  // another worktree. Rebase delegates to the owning worktree in place, so it
  // stays enabled (naming that worktree in its confirmation).
  it("disables Reset while keeping Rebase enabled when the dragged branch lives in another worktree", () => {
    const checkoutBranch = vi.fn().mockResolvedValue(undefined);
    useRepo.setState({
      summary: localSummary,
      branches: [localBranch("feature"), localBranch("main")],
      worktrees: [{ name: "repo-feature", path: "/work/repo-feature", branch: "feature", isMain: false, bare: false, prunable: false, locked: false }],
      checkoutBranch,
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    const rebase = screen.getByRole("menuitem", { name: /Rebase feature onto main/ });
    const reset = screen.getByRole("menuitem", { name: /Reset feature to main/ });
    expect(rebase).not.toHaveAttribute("aria-disabled", "true");
    expect(reset).toHaveAttribute("aria-disabled", "true");
    expect(reset).toHaveTextContent("feature is checked out in worktree repo-feature");

    // Clicking the disabled Reset op does nothing — no checkout is attempted.
    fireEvent.click(reset);
    expect(checkoutBranch).not.toHaveBeenCalled();

    // Merge checks out the *target* (main), which is free, so it stays enabled.
    expect(screen.getByRole("menuitem", { name: /Merge feature into main/ })).not.toHaveAttribute("aria-disabled", "true");
  });

  it("disables Merge when the drop-target branch lives in another worktree", () => {
    useRepo.setState({
      summary: localSummary,
      branches: [localBranch("feature"), localBranch("main")],
      worktrees: [{ name: "repo-main", path: "/work/repo-main", branch: "main", isMain: false, bare: false, prunable: false, locked: false }],
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    const merge = screen.getByRole("menuitem", { name: /Merge feature into main/ });
    expect(merge).toHaveAttribute("aria-disabled", "true");
    expect(merge).toHaveTextContent("main is checked out in worktree repo-main");

    // Rebasing/resetting the dragged branch checks out feature (free) — enabled.
    expect(screen.getByRole("menuitem", { name: /Rebase feature onto main/ })).not.toHaveAttribute("aria-disabled", "true");
  });

  it("keeps fast-forward enabled when the dragged branch lives in another worktree", async () => {
    // Fast-forward updates the branch in its owning worktree, so it stays
    // clickable when the branch is held elsewhere — unlike rebase/reset.
    invokeMock.mockImplementation((cmd: string, args: { from: string; to: string }) => {
      if (cmd === "can_fast_forward") {
        // Advancing feature to main (sourceToTarget) is possible → FF is offered.
        return Promise.resolve(args.from === "2222222" && args.to === "1111111");
      }
      return Promise.reject(new Error(`unexpected invoke: ${cmd}`));
    });
    useRepo.setState({
      summary: localSummary,
      branches: [
        { ...localBranch("feature"), target: "1111111" },
        { ...localBranch("main"), target: "2222222" },
      ],
      worktrees: [{ name: "repo-feature", path: "/work/repo-feature", branch: "feature", isMain: false, bare: false, prunable: false, locked: false }],
    });
    openActionMenu("feature", "main");
    render(<ActionMenu />);

    const ff = await screen.findByRole("menuitem", { name: /Fast-forward feature to main/ });
    expect(ff).not.toHaveAttribute("aria-disabled", "true");
    // Rebase delegates to the owning worktree; Reset still requires checkout here.
    expect(screen.getByRole("menuitem", { name: /Rebase feature onto main/ })).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: /Reset feature to main/ })).toHaveAttribute("aria-disabled", "true");
  });

  it("keeps rebase enabled and guards reset of the dragged branch when dropped on a commit", () => {
    useRepo.setState({
      summary: localSummary,
      branches: [localBranch("feature")],
      worktrees: [{ name: "repo-feature", path: "/work/repo-feature", branch: "feature", isMain: false, bare: false, prunable: false, locked: false }],
    });
    useUi.setState({
      menu: { kind: MenuKind.Action, state: {
        x: 10,
        y: 10,
        from: { name: "feature", kind: "local" },
        to: { kind: "commit", sha: "deadbeefcafe", shortSha: "deadbee" },
      } },
    });
    render(<ActionMenu />);

    expect(screen.getByRole("menuitem", { name: /Rebase feature onto deadbee/ })).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: /Reset feature to deadbee/ })).toHaveAttribute("aria-disabled", "true");
  });

  it("rebases and resets the dragged branch onto a dropped-on commit by its full sha", async () => {
    const rebaseOnto = vi.fn().mockResolvedValue("Rebased");
    const resetBranchTo = vi.fn().mockResolvedValue("Reset");
    useRepo.setState({ summary: localSummary, branches: [localBranch("feature")], rebaseOnto, resetBranchTo });
    const dropOnCommit = () =>
      useUi.setState({
        menu: { kind: MenuKind.Action, state: {
          x: 10,
          y: 10,
          from: { name: "feature", kind: "local" },
          to: { kind: "commit", sha: "deadbeefcafe", shortSha: "deadbee" },
        } },
      });
    dropOnCommit();
    const { unmount } = render(<ActionMenu />);

    // The confirm shows the short sha; the write gets the full one.
    fireEvent.click(screen.getByRole("menuitem", { name: /Rebase feature onto deadbee/ }));
    const rebase = useUi.getState().confirm!;
    const rebaseFact1 = rebase.facts?.[1];
    expect(rebaseFact1 && { ...rebaseFact1, label: resolveText(rebaseFact1.label) }).toEqual({
      label: "2. Replay its commits onto",
      value: "deadbee",
      kind: "ref",
    });
    rebase.onConfirm();
    await waitFor(() => expect(rebaseOnto).toHaveBeenCalledWith("feature", "deadbeefcafe"));
    unmount();

    useUi.setState({ confirm: null });
    dropOnCommit();
    render(<ActionMenu />);
    fireEvent.click(screen.getByRole("menuitem", { name: /Reset feature to deadbee/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Mixed — keep changes unstaged" }));
    await waitFor(() => expect(useUi.getState().confirm).not.toBeNull());
    const fact1 = useUi.getState().confirm!.facts?.[1];
    expect(fact1 && { ...fact1, label: resolveText(fact1.label) }).toEqual({
      label: "2. Reset it to",
      value: "deadbee",
      kind: "ref",
    });
    useUi.getState().confirm!.onConfirm();
    await waitFor(() =>
      expect(resetBranchTo).toHaveBeenCalledWith("feature", "deadbeefcafe", "mixed", expect.anything()),
    );
  });

  it("disables the target-moving ops when a remote source is dropped on a target held elsewhere", () => {
    useRepo.setState({
      summary: localSummary,
      branches: [remoteBranch("origin/feature"), localBranch("main")],
      worktrees: [{ name: "repo-main", path: "/work/repo-main", branch: "main", isMain: false, bare: false, prunable: false, locked: false }],
    });
    useUi.setState({
      menu: { kind: MenuKind.Action, state: {
        x: 10,
        y: 10,
        from: { name: "origin/feature", kind: "remote" },
        to: { kind: "local", name: "main" },
      } },
    });
    render(<ActionMenu />);

    // Merge and reset still check out main → disabled. Rebase now moves
    // feature onto main, and feature is free in this worktree.
    expect(screen.getByRole("menuitem", { name: /Merge origin\/feature into main/ })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: /Rebase feature onto main/ })).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: /Reset main to origin\/feature/ })).toHaveAttribute("aria-disabled", "true");
  });

  it("disables rebase of a remote feature when its unaligned local counterpart is held elsewhere", () => {
    useRepo.setState({
      summary: localSummary,
      branches: [
        { ...remoteBranch("origin/feature"), target: "2222222" },
        localBranch("main"),
        { ...localBranch("feature"), target: "1111111" },
      ],
      worktrees: [{ name: "repo-feature", path: "/work/repo-feature", branch: "feature", isMain: false, bare: false, prunable: false, locked: false }],
    });
    useUi.setState({
      menu: { kind: MenuKind.Action, state: {
        x: 10,
        y: 10,
        from: { name: "origin/feature", kind: "remote" },
        to: { kind: "local", name: "main" },
      } },
    });
    render(<ActionMenu />);

    const rebase = screen.getByRole("menuitem", { name: /Rebase feature onto main/ });
    expect(rebase).toHaveAttribute("aria-disabled", "true");
    expect(rebase).toHaveTextContent("feature is checked out in worktree repo-feature");
  });

  it("does not swallow Escape for bubble-phase listeners while closed, and closes on Escape while open", () => {
    const onWindowKeyDown = vi.fn();
    window.addEventListener("keydown", onWindowKeyDown);
    try {
      // ActionMenu stays mounted in AppOverlays when menu is null; its dismiss
      // listener must stay inactive so Escape reaches workspace/modal handlers.
      useUi.setState({ menu: null });
      render(<ActionMenu />);

      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(onWindowKeyDown).toHaveBeenCalledTimes(1);

      // Once open, Escape closes the menu and stops propagation to window.
      act(() => {
        useUi.setState({
          menu: {
            kind: MenuKind.Action,
            state: {
              x: 10,
              y: 10,
              from: { name: "feature", kind: "local" },
              to: { kind: "local", name: "main" },
            },
          },
        });
      });
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(useUi.getState().menu).toBeNull();
      expect(onWindowKeyDown).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", onWindowKeyDown);
    }
  });
});
