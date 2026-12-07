import { afterEach, describe, it, expect, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

// The dialog subscribes to the backend's `handoff-progress` events; capture the
// handlers so tests can drive the checklist.
const { progressListeners } = vi.hoisted(() => ({
  progressListeners: [] as Array<(e: { payload: { step: string } }) => void>,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (_event: string, cb: (e: { payload: { step: string } }) => void) => {
    progressListeners.push(cb);
    return () => {
      const i = progressListeners.indexOf(cb);
      if (i >= 0) progressListeners.splice(i, 1);
    };
  }),
}));

import { applyLocale, resetToDefaultLocale } from "@/lib/i18n";
import { HandoffDialog } from "./HandoffDialog";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { useNotifications } from "@/store/notifications";
import type { WorktreeInfo } from "@/lib/api";

const worktrees: WorktreeInfo[] = [
  { name: "repo", path: "/work/repo", branch: "main", isMain: true, bare: false, prunable: false, locked: false },
  { name: "repo-feature", path: "/work/repo-feature", branch: "feature", isMain: false, bare: false, prunable: false, locked: false },
  { name: "repo-scratch", path: "/work/repo-scratch", branch: null, isMain: false, bare: false, prunable: false, locked: false },
];

const openDialog = () =>
  useUi.setState({
    handoff: { branch: "feature", sourcePath: "/work/repo-feature", sourceChanges: 2 },
  });

const emitStep = (step: string) =>
  act(() => {
    for (const cb of [...progressListeners]) cb({ payload: { step } });
  });

describe("HandoffDialog", () => {
  beforeEach(() => {
    progressListeners.length = 0;
    useUi.setState({ handoff: null, handoffRunning: false });
    useNotifications.setState({ toasts: [] });
    useRepo.setState({ worktrees });
  });

  it("offers the other worktrees as destinations and names the carried changes", () => {
    openDialog();
    render(<HandoffDialog />);
    const select = screen.getByRole("combobox", { name: "Destination workspace" });
    // Source is excluded; main first, then the detached scratch worktree.
    expect(Array.from((select as HTMLSelectElement).options).map((o) => o.value)).toEqual([
      "/work/repo",
      "/work/repo-scratch",
    ]);
    expect(screen.getByText(/2 uncommitted changes .* carried/)).toBeInTheDocument();
  });

  // "Check out here…" opens the dialog with the open worktree preset — the
  // picker stays, so it's a default the user can still change.
  it("preselects the caller-provided destination", () => {
    useUi.setState({
      handoff: {
        branch: "feature",
        sourcePath: "/work/repo-feature",
        sourceChanges: null,
        destPath: "/work/repo-scratch",
      },
    });
    render(<HandoffDialog />);
    const select = screen.getByRole("combobox", { name: "Destination workspace" }) as HTMLSelectElement;
    expect(select.value).toBe("/work/repo-scratch");
  });

  it("falls back to the first destination when the preselected path is not a valid option", () => {
    useUi.setState({
      handoff: {
        branch: "feature",
        sourcePath: "/work/repo-feature",
        sourceChanges: null,
        destPath: "/gone",
      },
    });
    render(<HandoffDialog />);
    const select = screen.getByRole("combobox", { name: "Destination workspace" }) as HTMLSelectElement;
    expect(select.value).toBe("/work/repo");
  });

  it("keeps the selected destination in range as worktrees come and go", () => {
    openDialog();
    render(<HandoffDialog />);
    const select = () =>
      screen.getByRole("combobox", { name: "Destination workspace" }) as HTMLSelectElement;

    // Pick the detached scratch worktree explicitly.
    fireEvent.change(select(), { target: { value: "/work/repo-scratch" } });
    expect(select().value).toBe("/work/repo-scratch");

    // A watcher refresh drops that worktree — the picker must fall back to the
    // first valid option rather than pointing at a gone path.
    act(() =>
      useRepo.setState({
        worktrees: worktrees.filter((w) => w.path !== "/work/repo-scratch"),
      }),
    );
    expect(select().value).toBe("/work/repo");

    // The worktree reappears before the user submits — their explicit pick is
    // honored again (derivation keeps the raw choice; it isn't overwritten).
    act(() => useRepo.setState({ worktrees }));
    expect(select().value).toBe("/work/repo-scratch");
  });

  it("submits the in-range destination after its original pick went away", async () => {
    let resolveMove!: (msg: string) => void;
    const moveBranchToWorktree = vi.fn(
      () => new Promise<string>((resolve) => (resolveMove = resolve)),
    );
    useRepo.setState({ moveBranchToWorktree });
    openDialog();
    render(<HandoffDialog />);
    const select = screen.getByRole("combobox", { name: "Destination workspace" });

    fireEvent.change(select, { target: { value: "/work/repo-scratch" } });
    act(() =>
      useRepo.setState({
        worktrees: worktrees.filter((w) => w.path !== "/work/repo-scratch"),
        moveBranchToWorktree,
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Hand off" }));
    await waitFor(() =>
      expect(moveBranchToWorktree).toHaveBeenCalledWith(
        "feature",
        "/work/repo-feature",
        "/work/repo",
        true,
      ),
    );
    await act(async () => resolveMove("Moved feature to main"));
  });

  it("submits the original pick when the worktree reappears before submit", async () => {
    let resolveMove!: (msg: string) => void;
    const moveBranchToWorktree = vi.fn(
      () => new Promise<string>((resolve) => (resolveMove = resolve)),
    );
    useRepo.setState({ moveBranchToWorktree });
    openDialog();
    render(<HandoffDialog />);
    const select = screen.getByRole("combobox", { name: "Destination workspace" });

    // Pick scratch, it vanishes, then reappears — the run must target the
    // restored original path, not the fallback it snapped to while gone.
    fireEvent.change(select, { target: { value: "/work/repo-scratch" } });
    act(() =>
      useRepo.setState({ worktrees: worktrees.filter((w) => w.path !== "/work/repo-scratch") }),
    );
    act(() => useRepo.setState({ worktrees }));

    fireEvent.click(screen.getByRole("button", { name: "Hand off" }));
    await waitFor(() =>
      expect(moveBranchToWorktree).toHaveBeenCalledWith(
        "feature",
        "/work/repo-feature",
        "/work/repo-scratch",
        true,
      ),
    );
    await act(async () => resolveMove("Moved feature to repo-scratch"));
  });

  it("disables and guards Hand off when every destination is filtered out", () => {
    const moveBranchToWorktree = vi.fn();
    useRepo.setState({ moveBranchToWorktree });
    openDialog();
    render(<HandoffDialog />);

    // Only the source worktree remains, so `handoffDestinationOptions` yields
    // nothing — the button must disable and submit must be a no-op.
    act(() =>
      useRepo.setState({
        worktrees: worktrees.filter((w) => w.path === "/work/repo-feature"),
        moveBranchToWorktree,
      }),
    );

    const button = screen.getByRole("button", { name: "Hand off" });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(moveBranchToWorktree).not.toHaveBeenCalled();
  });

  it("runs the carrying move and ticks the checklist off progress events", async () => {
    let resolveMove!: (msg: string) => void;
    const moveBranchToWorktree = vi.fn(
      () => new Promise<string>((resolve) => (resolveMove = resolve)),
    );
    useRepo.setState({ moveBranchToWorktree });
    openDialog();
    render(<HandoffDialog />);

    fireEvent.click(screen.getByRole("button", { name: "Hand off" }));
    await waitFor(() =>
      expect(moveBranchToWorktree).toHaveBeenCalledWith(
        "feature",
        "/work/repo-feature",
        "/work/repo",
        true,
      ),
    );
    // The checklist renders with the first row active.
    expect(screen.getByText("Checking out feature in main")).toBeInTheDocument();
    const statuses = () =>
      Array.from(document.querySelectorAll("[data-status]")).map((el) =>
        el.getAttribute("data-status"),
      );
    expect(statuses()).toEqual(["active", "pending", "pending", "pending", "pending"]);

    // A clean source skips the stash step: reaching `checkout` folds rows 0-1 in.
    emitStep("checkout");
    expect(statuses()).toEqual(["done", "done", "active", "pending", "pending"]);

    // Resolution swaps to the success screen (title names the destination
    // captured at submit; the backend message is the summary line).
    await act(async () => resolveMove("Handed off feature to main with 2 carried changes"));
    expect(screen.getByText("Handed off to main")).toBeInTheDocument();
    expect(
      screen.getByText("Handed off feature to main with 2 carried changes"),
    ).toBeInTheDocument();
    // The result stays readable, with a Close button to leave it.
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(useUi.getState().handoff).toBeNull();
  });

  it("starts a single run on a rapid double-click", async () => {
    let resolveMove!: (msg: string) => void;
    const moveBranchToWorktree = vi.fn(
      () => new Promise<string>((resolve) => (resolveMove = resolve)),
    );
    useRepo.setState({ moveBranchToWorktree });
    openDialog();
    render(<HandoffDialog />);

    // Both clicks land before the running re-render — the synchronous in-flight
    // latch must swallow the second (the store guard would surface it as a
    // spurious error screen).
    const button = screen.getByRole("button", { name: "Hand off" });
    fireEvent.click(button);
    fireEvent.click(button);
    // The run awaits the event subscription before invoking — wait for the move
    // to actually start before resolving it.
    await waitFor(() => expect(moveBranchToWorktree).toHaveBeenCalledTimes(1));
    await act(async () => resolveMove("Moved feature to main"));
    expect(moveBranchToWorktree).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Handed off to main")).toBeInTheDocument();
  });

  it("a reopened dialog can't start a second hand-off while the first is still in flight", async () => {
    let resolveMove!: (msg: string) => void;
    const moveBranchToWorktree = vi.fn(
      () => new Promise<string>((resolve) => (resolveMove = resolve)),
    );
    useRepo.setState({ openPaths: ["/work/repo"], moveBranchToWorktree });
    openDialog();
    const first = render(<HandoffDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Hand off" }));
    await waitFor(() => expect(moveBranchToWorktree).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    first.unmount();
    openDialog();
    render(<HandoffDialog />);
    // Disabled with a reason — not a click that lands on "Hand-off failed".
    const button = screen.getByRole("button", { name: "Hand off" });
    expect(button).toBeDisabled();
    expect(screen.getByText(/Another hand-off is still finishing/)).toBeInTheDocument();
    fireEvent.click(button);
    expect(moveBranchToWorktree).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Hand-off failed")).not.toBeInTheDocument();

    await act(async () => resolveMove("Moved feature to main"));
    await waitFor(() => expect(useUi.getState().handoffRunning).toBe(false));
  });

  it("shows the failure inline when the move rejects", async () => {
    useRepo.setState({
      moveBranchToWorktree: vi.fn().mockRejectedValue(new Error("Couldn't detach the source worktree")),
    });
    openDialog();
    render(<HandoffDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Hand off" }));
    await waitFor(() => expect(screen.getByText("Hand-off failed")).toBeInTheDocument());
    expect(screen.getByText(/Couldn't detach the source worktree/)).toBeInTheDocument();
  });

  it("stays silent when the dialog was closed mid-run on success with a repo still open", async () => {
    let resolveMove!: (msg: string) => void;
    useRepo.setState({
      openPaths: ["/work/repo"],
      moveBranchToWorktree: vi.fn(() => new Promise<string>((resolve) => (resolveMove = resolve))),
    });
    openDialog();
    render(<HandoffDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Hand off" }));
    await waitFor(() => expect(progressListeners.length).toBe(1));

    // Close while the move is still running — the run must keep going.
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(useUi.getState().handoff).toBeNull();

    await act(async () => resolveMove("Moved feature to main"));
    await waitFor(() => expect(useUi.getState().handoffRunning).toBe(false));
    expect(useNotifications.getState().toasts).toHaveLength(0);
  });

  it("toasts success on the welcome screen when closed mid-run with no open tabs", async () => {
    let resolveMove!: (msg: string) => void;
    useRepo.setState({
      openPaths: [],
      moveBranchToWorktree: vi.fn(() => new Promise<string>((resolve) => (resolveMove = resolve))),
    });
    openDialog();
    render(<HandoffDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Hand off" }));
    await waitFor(() => expect(progressListeners.length).toBe(1));

    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(useUi.getState().handoff).toBeNull();

    await act(async () => resolveMove("Moved feature to main"));
    await waitFor(() =>
      expect(useNotifications.getState().toasts.slice(-1)[0]?.title).toBe("Moved feature to main"),
    );
  });

  it("updates the destination main-checkout hint live when the language changes while open", async () => {
    openDialog();
    render(<HandoffDialog />);

    expect(screen.getByText("main · /work/repo")).toBeInTheDocument();

    await act(async () => {
      await applyLocale("zh-CN");
    });

    await waitFor(() => {
      expect(screen.getByText("主工作树 · /work/repo")).toBeInTheDocument();
    });
  });
});

afterEach(() => resetToDefaultLocale());
