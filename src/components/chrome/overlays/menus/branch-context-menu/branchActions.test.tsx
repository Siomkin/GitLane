import { describe, expect, it, vi } from "vitest";
import type { WorktreeInfo } from "@/lib/api";
import type { BranchMenuContext } from "./context";
import { createItems } from "./createActions";
import { integrateItems } from "./integrateActions";
import { worktreeItems } from "./worktreeActions";

function makeContext(over: Partial<BranchMenuContext> = {}): BranchMenuContext {
  const mainWt: WorktreeInfo = {
    name: "main",
    path: "/repo",
    branch: "main",
    head: "1111111",
    isMain: true,
    bare: false,
    locked: false,
    prunable: false,
  };
  const featWt: WorktreeInfo = {
    name: "feat",
    path: "/repo-feat",
    branch: "feat",
    head: "abcdef1234567",
    isMain: false,
    bare: false,
    locked: false,
    prunable: false,
  };
  return {
    b: "feat",
    cur: "main",
    tip: "abcdef1234567",
    tipShort: "abcdef1",
    isCurrent: false,
    headOid: "1111111",
    upstream: "origin/feat",
    workdir: "/repo",
    branches: ["main", "feat"],
    worktrees: [mainWt, featWt],
    existingWorktree: featWt,
    existingWorktreeInfo: featWt,
    handoffHere: { value: "/repo", label: "main" },
    canHandOff: true,
    canRemoveWorktree: true,
    worktreeCheckedOut: true,
    worktreeRef: "feat",
    canFf: true,
    act: vi.fn((fn: () => Promise<void>) => {
      void fn();
    }),
    close: vi.fn(),
    run: vi.fn(async (fn: () => Promise<void>) => {
      await fn();
    }),
    requestPrompt: vi.fn(),
    requestConfirm: vi.fn(),
    showToast: vi.fn(),
    openCreateBranchFrom: vi.fn(),
    openCompare: vi.fn(async () => {}),
    openHandoff: vi.fn(),
    createPatchAt: vi.fn(async () => {}),
    createTagAt: vi.fn(async () => {}),
    createAnnotatedTagAt: vi.fn(async () => {}),
    createWorktreeAt: vi.fn(async () => {}),
    cherryPickCommit: vi.fn(async () => {}),
    fastForwardTo: vi.fn(async () => {}),
    mergeInto: vi.fn(async () => {}),
    rebaseOnto: vi.fn(async () => {}),
    revertCommit: vi.fn(async () => {}),
    requestRemoveWorktree: vi.fn(async () => {}),
    ...over,
  } as unknown as BranchMenuContext;
}

describe("branch context menu action builders", () => {
  it("invokes create and compare submenu actions", () => {
    const ctx = makeContext();
    const items = createItems(ctx);

    items[0].onClick?.();
    expect(ctx.openCreateBranchFrom).toHaveBeenCalledWith("feat");

    const createSub = items[1].submenu ?? [];
    createSub[0].onClick?.();
    expect(ctx.requestPrompt).toHaveBeenCalled();
    const promptReq = vi.mocked(ctx.requestPrompt).mock.calls[0][0];
    promptReq.onSubmit("v1.0.0");
    expect(ctx.createTagAt).toHaveBeenCalledWith("v1.0.0", "abcdef1234567");

    createSub[1].onClick?.();
    createSub[2].onClick?.();
    createSub[3].onClick?.();
    expect(ctx.createPatchAt).toHaveBeenCalledWith("abcdef1234567");

    const compareSub = items[2].submenu ?? [];
    compareSub[0].onClick?.();
    expect(ctx.close).toHaveBeenCalled();
    expect(ctx.openCompare).toHaveBeenCalled();
    compareSub[1].onClick?.();
  });

  it("invokes integrate submenu actions and confirms rebase and revert", () => {
    const ctx = makeContext();
    const items = integrateItems(ctx);

    items[0].onClick?.();
    expect(ctx.cherryPickCommit).toHaveBeenCalledWith("abcdef1234567");

    const sub = items[1].submenu ?? [];
    sub[0].onClick?.();
    expect(ctx.fastForwardTo).toHaveBeenCalledWith("feat", "main");
    sub[1].onClick?.();
    expect(ctx.mergeInto).toHaveBeenCalledWith("feat", "main");
    sub[2].onClick?.();
    expect(ctx.requestConfirm).toHaveBeenCalled();
    vi.mocked(ctx.requestConfirm).mock.calls[0][0].onConfirm();
    expect(ctx.rebaseOnto).toHaveBeenCalledWith("main", "feat");

    items[2].onClick?.();
    vi.mocked(ctx.requestConfirm).mock.calls[1][0].onConfirm();
    expect(ctx.revertCommit).toHaveBeenCalledWith("abcdef1234567");
  });

  it("invokes worktree submenu actions including handoff and removal", () => {
    const ctx = makeContext();
    const items = worktreeItems(ctx);
    const sub = items[0].submenu ?? [];

    sub[0].onClick?.();
    expect(ctx.openHandoff).toHaveBeenCalled();
    sub[1].onClick?.();
    expect(ctx.close).toHaveBeenCalled();
    sub[2].onClick?.();
    sub[3].onClick?.();
    expect(ctx.requestRemoveWorktree).toHaveBeenCalledWith({ name: "feat", path: "/repo-feat" });
  });
});
