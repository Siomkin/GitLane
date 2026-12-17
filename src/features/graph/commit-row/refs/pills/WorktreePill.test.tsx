import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorktreePill } from "./WorktreePill";

const beginDragMock = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/branchPointerDrag", () => ({
  beginBranchPointerDrag: beginDragMock,
}));

beforeEach(() => {
  beginDragMock.mockReset();
});

describe("WorktreePill", () => {
  it("initiates a detached worktree pointer drag with stopPropagation", () => {
    render(
      <WorktreePill
        wt={{
          name: "wt-detached",
          path: "/repo/wt-detached",
          headOid: "aaaa1111bbbb2222",
          isMain: false,
          dirty: false,
        }}
      />,
    );

    const pill = screen.getByText("wt-detached").closest("span[data-worktree-drag-path]");
    expect(pill).not.toBeNull();
    fireEvent.pointerDown(pill!, { button: 0, clientX: 10, clientY: 20 });

    expect(beginDragMock).toHaveBeenCalledTimes(1);
    expect(beginDragMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: {
          kind: "worktree",
          path: "/repo/wt-detached",
          name: "wt-detached",
          headOid: "aaaa1111bbbb2222",
        },
        stopPropagation: true,
      }),
    );
  });
});
