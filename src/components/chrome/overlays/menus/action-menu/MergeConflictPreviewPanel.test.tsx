import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { BranchKind, type MergeConflictPreview } from "@/lib/api";
import { GraphTargetKind } from "@/lib/graphActions";
import { useRepo } from "@/store/repo";
import { MenuKind, useUi } from "@/store/ui";
import { ActionMenu } from "@/components/chrome/overlays/menus/ActionMenu";

const branch = (name: string, target: string) => ({
  name,
  kind: BranchKind.Local,
  target,
  isHead: name === "main",
  upstream: null,
  remote: null,
});

const mergeInto = vi.fn().mockResolvedValue("");

function openWith(over: Partial<MergeConflictPreview>) {
  invokeMock.mockImplementation((cmd: string) =>
    Promise.resolve(
      cmd === "preview_merge_conflicts"
        ? { available: true, oursOid: "m1", theirsOid: "f1", behindCount: 1, conflicts: [], truncated: false, ...over }
        : false,
    ),
  );
  render(<ActionMenu />);
}

beforeEach(() => {
  invokeMock.mockReset();
  mergeInto.mockClear();
  useRepo.setState({
    summary: {
      path: "/repo",
      workdir: "/repo",
      headBranch: "main",
      headOid: "m1",
      detached: false,
      unborn: false,
      isWorktree: false,
    },
    branches: [branch("main", "m1"), branch("feature", "f1")],
    worktrees: [],
    mergeInto,
  });
  useUi.setState({ confirm: null });
  useUi.getState().openMenu({
    kind: MenuKind.Action,
    state: {
      x: 10,
      y: 10,
      from: { kind: BranchKind.Local, name: "feature" },
      to: { kind: GraphTargetKind.Local, name: "main" },
    },
  });
});

describe("merge preview in the drop menu", () => {
  it("previews the source into the target and lists files without merging", async () => {
    openWith({
      conflicts: [
        { path: "src/a.ts", regions: 2 },
        { path: "src/b.ts", regions: 1 },
        { path: "logo.png", regions: 0 },
      ],
    });
    expect(await screen.findByText("3 files · 3 conflicts")).toBeInTheDocument();
    expect(invokeMock).toHaveBeenCalledWith("preview_merge_conflicts", { path: "/repo", ours: "m1", theirs: "f1" });
    expect(screen.queryByText("a.ts")).toBeNull();

    await userEvent.click(screen.getByRole("menuitem", { name: "Conflicting files" }));
    expect(screen.getByText("a.ts")).toBeInTheDocument();
    expect(screen.getByText("2 regions")).toBeInTheDocument();
    expect(screen.getByText("1 region")).toBeInTheDocument();
    expect(screen.getByText("Non-text conflict")).toBeInTheDocument();
    expect(mergeInto).not.toHaveBeenCalled();
  });

  it.each([
    ["Clean merge · 0 conflicts", {}],
    ["Preview unavailable", { available: false }],
    ["1 file would conflict", { conflicts: [{ path: "logo.png", regions: 0 }] }],
    ["1+ files", { conflicts: [{ path: "a", regions: 1 }], truncated: true }],
  ])("shows %s and keeps Merge usable", async (label, over) => {
    openWith(over);
    expect(await screen.findByText(label)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: /^Merge/ }));
    await waitFor(() => expect(mergeInto).toHaveBeenCalledWith("feature", "main"));
  });
});
