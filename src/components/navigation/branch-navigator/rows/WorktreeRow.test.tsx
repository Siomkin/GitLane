import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BranchKind } from "@/lib/api";
import { WorktreeRow } from "./WorktreeRow";

const beginDragMock = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/branchPointerDrag", () => ({
  beginBranchPointerDrag: beginDragMock,
}));

const baseWt = {
  name: "wt",
  path: "/repo/wt",
  branch: null as string | null,
  head: "aaaa1111bbbb2222" as string | null,
  isMain: false,
  bare: false,
  prunable: false,
  locked: false,
};

beforeEach(() => {
  beginDragMock.mockReset();
});

describe("WorktreeRow", () => {
  it("drags a branch-backed worktree row as BranchKind.Local", () => {
    render(
      <WorktreeRow
        wt={{ ...baseWt, branch: "feature/x" }}
        oid="aaaa1111bbbb2222"
        isActive={false}
        label="feature/x"
      />,
    );

    fireEvent.pointerDown(screen.getByRole("button", { name: /^Reveal worktree feature\/x$/i }), {
      button: 0,
      clientX: 10,
      clientY: 10,
    });

    expect(beginDragMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: { kind: BranchKind.Local, name: "feature/x" },
      }),
    );
  });

  it("drags a detached worktree row as kind worktree", () => {
    render(
      <WorktreeRow
        wt={{ ...baseWt, name: "wt-detached", path: "/repo/wt-detached", branch: null }}
        oid="aaaa1111bbbb2222"
        isActive={false}
        label="wt-detached"
      />,
    );

    fireEvent.pointerDown(screen.getByRole("button", { name: /^Reveal worktree wt-detached$/i }), {
      button: 0,
      clientX: 10,
      clientY: 10,
    });

    expect(beginDragMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: {
          kind: "worktree",
          path: "/repo/wt-detached",
          name: "wt-detached",
          headOid: "aaaa1111bbbb2222",
        },
      }),
    );
  });

  it("does not initiate drag for bare or prunable worktrees", () => {
    const { rerender } = render(
      <WorktreeRow
        wt={{ ...baseWt, bare: true }}
        oid={undefined}
        isActive={false}
        label="bare-repo"
      />,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: /^Reveal worktree bare-repo$/i }), { button: 0 });
    expect(beginDragMock).not.toHaveBeenCalled();

    rerender(
      <WorktreeRow
        wt={{ ...baseWt, prunable: true }}
        oid="aaaa1111bbbb2222"
        isActive={false}
        label="missing-wt"
      />,
    );
    fireEvent.pointerDown(screen.getByRole("button", { name: /^Reveal worktree missing-wt$/i }), { button: 0 });
    expect(beginDragMock).not.toHaveBeenCalled();
  });
});
