import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { WorktreeConflictDialog } from "./WorktreeConflictDialog";

const openWorktreeMock = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  openWorktreeMock.mockClear();
  useRepo.setState({ openWorktree: openWorktreeMock });
  useUi.setState({ worktreeConflictDialog: null });
});

describe("WorktreeConflictDialog", () => {
  it("renders nothing when closed", () => {
    const { container } = render(<WorktreeConflictDialog />);
    expect(container.firstChild).toBeNull();
  });

  it("opens the conflicted worktree in place when clicking Open worktree", () => {
    useUi.getState().openWorktreeConflictDialog({ path: "/repo/wt-conflict", name: "wt-conflict" });
    render(<WorktreeConflictDialog />);

    expect(screen.getByText("wt-conflict")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open worktree" }));

    expect(useUi.getState().worktreeConflictDialog).toBeNull();
    expect(openWorktreeMock).toHaveBeenCalledWith("/repo/wt-conflict", undefined);
  });

  it("opens the conflicted worktree in a new tab when clicking Open in new tab", () => {
    useUi.getState().openWorktreeConflictDialog({ path: "/repo/wt-conflict", name: "wt-conflict" });
    render(<WorktreeConflictDialog />);

    fireEvent.click(screen.getByRole("button", { name: "Open in new tab" }));

    expect(useUi.getState().worktreeConflictDialog).toBeNull();
    expect(openWorktreeMock).toHaveBeenCalledWith("/repo/wt-conflict", { newTab: true });
  });

  it("dismisses without opening when clicking Stay here", () => {
    useUi.getState().openWorktreeConflictDialog({ path: "/repo/wt-conflict", name: "wt-conflict" });
    render(<WorktreeConflictDialog />);

    fireEvent.click(screen.getByRole("button", { name: "Stay here" }));

    expect(useUi.getState().worktreeConflictDialog).toBeNull();
    expect(openWorktreeMock).not.toHaveBeenCalled();
  });
});
