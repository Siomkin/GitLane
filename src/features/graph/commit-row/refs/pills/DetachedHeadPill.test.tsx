import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useRepo } from "@/store/repo";
import { DetachedHeadPill } from "./DetachedHeadPill";

const beginDragMock = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/branchPointerDrag", () => ({
  beginBranchPointerDrag: beginDragMock,
}));

beforeEach(() => {
  beginDragMock.mockReset();
  useRepo.setState({
    summary: {
      path: "/repo/wt-active",
      workdir: "/repo/wt-active",
      headBranch: null,
      headOid: "deadbeef12345678",
      detached: true,
      unborn: false,
      isWorktree: true,
    },
    worktrees: [
      {
        name: "wt-active",
        path: "/repo/wt-active",
        branch: null,
        head: "deadbeef12345678",
        isMain: false,
        bare: false,
        prunable: false,
        locked: false,
      },
    ],
  });
});

describe("DetachedHeadPill", () => {
  it("initiates a detached worktree pointer drag for the active worktree", () => {
    render(<DetachedHeadPill />);

    const pill = screen.getByText(/detached/i).closest("span[data-worktree-drag-path]");
    expect(pill).not.toBeNull();
    fireEvent.pointerDown(pill!, { button: 0, clientX: 15, clientY: 25 });

    expect(beginDragMock).toHaveBeenCalledTimes(1);
    expect(beginDragMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: {
          kind: "worktree",
          path: "/repo/wt-active",
          name: "wt-active",
          headOid: "deadbeef12345678",
        },
        stopPropagation: true,
      }),
    );
  });
});
