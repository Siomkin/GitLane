import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { BranchKind, type MergeConflictPreview } from "@/lib/api";
import type { PrSummary } from "@/lib/prs";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { PrBaseDriftBadge } from "./PrBaseDriftBadge";

const pr = { num: 7, state: "open", branch: "feat", headOid: "f1", base: "main" } as PrSummary;
const mergeInto = vi.fn().mockResolvedValue("");
const branch = (name: string, target: string) => ({
  name,
  kind: BranchKind.Local,
  target,
  isHead: name === "feat",
  upstream: null,
  remote: null,
});

async function show(over: Partial<MergeConflictPreview>) {
  invokeMock.mockResolvedValue({
    available: true,
    oursOid: "f1",
    theirsOid: "m1",
    behindCount: 4,
    conflicts: [],
    truncated: false,
    ...over,
  });
  const view = render(<PrBaseDriftBadge pr={pr} />);
  await act(async () => {});
  return view;
}

const conflicts = [
  { path: "src/a.ts", regions: 2 },
  { path: "src/b.ts", regions: 1 },
];

beforeEach(() => {
  invokeMock.mockReset();
  mergeInto.mockClear();
  useUi.setState({ confirm: null });
  useRepo.setState({
    summary: {
      path: "/repo",
      workdir: "/repo",
      headBranch: "feat",
      headOid: "f1",
      detached: false,
      unborn: false,
      isWorktree: false,
    },
    branches: [branch("main", "m1"), branch("feat", "f1")],
    worktrees: [],
    forge: null,
    mergeInto,
  });
});

describe("PrBaseDriftBadge", () => {
  it("warns about conflicts and merges the base into the PR branch", async () => {
    await show({ conflicts });
    expect(invokeMock).toHaveBeenCalledWith("preview_merge_conflicts", { path: "/repo", ours: "f1", theirs: "m1" });
    expect(screen.getByText("2 files would conflict")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /main is 4 commits ahead/ }));
    expect(screen.getByText("a.ts")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Merge & resolve" }));
    expect(mergeInto).toHaveBeenCalledWith("main", "feat");
  });

  it("asks nothing about a local branch that only shares the PR's name", async () => {
    useRepo.setState({ branches: [branch("main", "m1"), branch("feat", "mine")] });
    const { container } = await show({ conflicts });
    expect(container).toBeEmptyDOMElement();
    expect(invokeMock).not.toHaveBeenCalledWith("preview_merge_conflicts", expect.anything());
  });

  it("asks before checking out a PR branch that isn't current", async () => {
    useRepo.setState({ summary: { ...useRepo.getState().summary!, headBranch: "main", headOid: "m1" } });
    await show({ conflicts });
    await userEvent.click(screen.getByRole("button", { expanded: false }));
    await userEvent.click(screen.getByRole("button", { name: "Merge & resolve" }));
    expect(mergeInto).not.toHaveBeenCalled();
    await act(async () => useUi.getState().confirm!.onConfirm());
    expect(mergeInto).toHaveBeenCalledWith("main", "feat");
  });

  it("disables the merge while another worktree holds the PR branch", async () => {
    useRepo.setState({
      worktrees: [
        { name: "wt", path: "/work/wt", branch: "feat", head: "f1", isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    await show({ conflicts });
    await userEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByRole("button", { name: "Merge & resolve" })).toBeDisabled();
    expect(screen.getByText("feat is checked out in worktree wt")).toBeInTheDocument();
  });

  it("gives no warning for a clean merge and nothing when the base has not moved", async () => {
    const { unmount } = await show({});
    expect(screen.getByText("main is 4 commits ahead · merges cleanly")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    unmount();
    const { container } = await show({ behindCount: 0 });
    expect(container).toBeEmptyDOMElement();
  });
});
