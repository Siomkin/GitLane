import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BranchKind, api } from "@/lib/api";
import { GraphTargetKind } from "@/lib/graphActions";
import { resolveText } from "@/lib/i18n";
import { useRepo } from "@/store/repo";
import { MenuKind, useUi } from "@/store/ui";
import { ActionMenu } from "./ActionMenu";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      canFastForward: vi.fn(),
    },
  };
});

const rebaseOntoMock = vi.fn().mockResolvedValue("Rebased.");
const rebaseWorktreeMock = vi.fn().mockResolvedValue("Rebased.");
const fastForwardWorktreeMock = vi.fn().mockResolvedValue("Fast-forwarded.");

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.canFastForward).mockResolvedValue(false);
  useUi.setState({ menu: null, confirm: null });
  useRepo.setState({
    summary: {
      path: "/repo/main",
      workdir: "/repo/main",
      headBranch: "main",
      headOid: "1111111111111111",
      detached: false,
      unborn: false,
      isWorktree: false,
    },
    branches: [
      {
        name: "main",
        kind: BranchKind.Local,
        target: "1111111111111111",
        isHead: true,
        upstream: null,
        remote: null,
      },
      {
        name: "latest",
        kind: BranchKind.Local,
        target: "2222222222222222",
        isHead: false,
        upstream: null,
        remote: null,
      },
      {
        name: "feature",
        kind: BranchKind.Local,
        target: "3333333333333333",
        isHead: false,
        upstream: null,
        remote: null,
      },
    ],
    worktrees: [
      {
        name: "main",
        path: "/repo/main",
        branch: "main",
        head: "1111111111111111",
        isMain: true,
        bare: false,
        prunable: false,
        locked: false,
      },
      {
        name: "wt-feature",
        path: "/repo/wt-feature",
        branch: "feature",
        head: "3333333333333333",
        isMain: false,
        bare: false,
        prunable: false,
        locked: false,
      },
      {
        name: "wt-detached",
        path: "/repo/wt-detached",
        branch: null,
        head: "4444444444444444",
        isMain: false,
        bare: false,
        prunable: false,
        locked: false,
      },
    ],
    rebaseOnto: rebaseOntoMock,
    rebaseWorktree: rebaseWorktreeMock,
    fastForwardWorktree: fastForwardWorktreeMock,
  });
});

describe("ActionMenu", () => {
  it("enables Rebase for a branch checked out in another non-bare, non-prunable worktree while keeping Reset disabled", () => {
    useUi.getState().openMenu({
      kind: MenuKind.Action,
      state: {
        x: 100,
        y: 100,
        from: { kind: BranchKind.Local, name: "feature" },
        to: { kind: GraphTargetKind.Local, name: "latest" },
      },
    });

    render(<ActionMenu />);

    const rebaseBtn = screen.getByRole("menuitem", { name: /Rebase/i });
    const resetBtn = screen.getByRole("menuitem", { name: /Reset/i });
    expect(rebaseBtn).not.toHaveAttribute("aria-disabled", "true");
    expect(resetBtn).toHaveAttribute("aria-disabled", "true");

    fireEvent.click(rebaseBtn);
    const confirm = useUi.getState().confirm;
    expect(confirm).not.toBeNull();
    expect(confirm?.facts?.some((f) => f.value === "wt-feature")).toBe(true);
    expect(resolveText(confirm!.confirmLabel!)).toBe("Rebase");

    confirm?.onConfirm();
    expect(rebaseOntoMock).toHaveBeenCalledWith("feature", "latest", {
      path: "/repo/wt-feature",
      name: "wt-feature",
      expectedSourceOid: "3333333333333333",
      expectedOntoOid: "2222222222222222",
    });
  });

  it("keeps the confirmation-time source and target OIDs when branches advance before confirm", () => {
    useUi.getState().openMenu({
      kind: MenuKind.Action,
      state: {
        x: 100,
        y: 100,
        from: { kind: BranchKind.Local, name: "feature" },
        to: { kind: GraphTargetKind.Local, name: "latest" },
      },
    });

    render(<ActionMenu />);
    fireEvent.click(screen.getByRole("menuitem", { name: /Rebase/i }));
    const confirm = useUi.getState().confirm;
    expect(confirm).not.toBeNull();

    // Watcher refreshes the branch list with new commits on both branches while confirm is open.
    useRepo.setState({
      branches: useRepo.getState().branches.map((b) =>
        b.name === "feature"
          ? { ...b, target: "9999999999999999" }
          : b.name === "latest"
            ? { ...b, target: "8888888888888888" }
            : b,
      ),
    });

    confirm?.onConfirm();
    expect(rebaseOntoMock).toHaveBeenCalledWith("feature", "latest", {
      path: "/repo/wt-feature",
      name: "wt-feature",
      expectedSourceOid: "3333333333333333",
      expectedOntoOid: "2222222222222222",
    });
  });

  it("keeps Rebase disabled when the owning worktree is prunable", () => {
    useRepo.setState({
      worktrees: useRepo
        .getState()
        .worktrees.map((wt) => (wt.path === "/repo/wt-feature" ? { ...wt, prunable: true } : wt)),
    });
    useUi.getState().openMenu({
      kind: MenuKind.Action,
      state: {
        x: 100,
        y: 100,
        from: { kind: BranchKind.Local, name: "feature" },
        to: { kind: GraphTargetKind.Local, name: "latest" },
      },
    });

    render(<ActionMenu />);

    expect(screen.getByRole("menuitem", { name: /Rebase/i })).toHaveAttribute("aria-disabled", "true");
  });

  it("probes canFastForward against detached headOid and offers Fast-forward and Rebase without Merge or Reset", async () => {
    vi.mocked(api.canFastForward).mockResolvedValue(true);
    useUi.getState().openMenu({
      kind: MenuKind.Action,
      state: {
        x: 100,
        y: 100,
        from: {
          kind: "worktree",
          path: "/repo/wt-detached",
          name: "wt-detached",
          headOid: "4444444444444444",
        },
        to: { kind: GraphTargetKind.Local, name: "latest" },
      },
    });

    render(<ActionMenu />);

    await waitFor(() => {
      expect(screen.getByRole("menuitem", { name: /Fast-forward/i })).toBeTruthy();
    });
    expect(api.canFastForward).toHaveBeenCalledWith(
      "/repo/main",
      "2222222222222222",
      "4444444444444444",
    );
    expect(screen.queryByRole("menuitem", { name: /Merge/i })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Reset/i })).toBeNull();

    fireEvent.click(screen.getByRole("menuitem", { name: /Fast-forward/i }));
    expect(fastForwardWorktreeMock).toHaveBeenCalledWith(
      "/repo/wt-detached",
      "wt-detached",
      "4444444444444444",
      "latest",
      "2222222222222222",
    );
  });

  it("rebases a detached worktree via confirmRebase showing worktree + detached HEAD chips and captured target OID", () => {
    useUi.getState().openMenu({
      kind: MenuKind.Action,
      state: {
        x: 100,
        y: 100,
        from: {
          kind: "worktree",
          path: "/repo/wt-detached",
          name: "wt-detached",
          headOid: "4444444444444444",
        },
        to: { kind: GraphTargetKind.Local, name: "latest" },
      },
    });

    render(<ActionMenu />);

    fireEvent.click(screen.getByRole("menuitem", { name: /Rebase/i }));
    const confirm = useUi.getState().confirm;
    expect(confirm).not.toBeNull();
    expect(confirm?.icon).toBe("worktree");
    expect(confirm?.facts?.map((f) => ({ value: f.value, kind: f.kind }))).toEqual([
      { value: "wt-detached", kind: "worktree" },
      { value: "HEAD (4444444)", kind: "commit" },
      { value: "latest", kind: "ref" },
    ]);

    confirm?.onConfirm();
    expect(rebaseWorktreeMock).toHaveBeenCalledWith(
      "/repo/wt-detached",
      "wt-detached",
      "4444444444444444",
      "latest",
      "2222222222222222",
    );
  });

  it("uses the worktree icon and detached HEAD commit chip when confirming an active detached worktree rebase", () => {
    useUi.getState().openMenu({
      kind: MenuKind.Action,
      state: {
        x: 100,
        y: 100,
        from: {
          kind: "worktree",
          path: "/repo/main",
          name: "main",
          headOid: "1111111111111111",
        },
        to: { kind: GraphTargetKind.Local, name: "latest" },
      },
    });

    render(<ActionMenu />);
    fireEvent.click(screen.getByRole("menuitem", { name: /Rebase/i }));
    const confirm = useUi.getState().confirm;
    expect(confirm?.icon).toBe("worktree");
    expect(confirm?.facts?.map((f) => ({ value: f.value, kind: f.kind }))).toEqual([
      { value: "HEAD (1111111)", kind: "commit" },
      { value: "latest", kind: "ref" },
    ]);
  });

  it("is operable from the keyboard", async () => {
    const user = userEvent.setup();
    useUi.getState().openMenu({
      kind: MenuKind.Action,
      state: {
        x: 100,
        y: 100,
        from: { kind: "worktree", path: "/repo/main", name: "main", headOid: "1111111111111111" },
        to: { kind: GraphTargetKind.Local, name: "latest" },
      },
    });
    render(<ActionMenu />);

    await user.keyboard("{ArrowDown}");
    expect(screen.getAllByRole("menuitem")[0]).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(useUi.getState().menu).toBeNull();
  });
});
