import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { FileChange } from "@/lib/api";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import {
  ChangesView,
  FileListSort,
  FileListView,
  StagingGroupBy,
  StagingOrder,
  TrackedOrder,
} from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { useAcpAgents } from "@/store/acpAgents";
import { useTerminalAgents } from "@/store/terminalAgents";
import { emptyIpcInvoke } from "@/test/ipcFixtures";
import { summary } from "@/test/repoFixtures";
import { WorkingInspector } from "@/features/changes/working-inspector/WorkingInspector";

const file = (path: string): FileChange => ({ path, status: "M", add: 1, del: 0, binary: false });

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation(emptyIpcInvoke);
  useRepo.setState({
    summary,
    fileView: null,
    compare: null,
    fileHistory: null,
    operation: null,
    // a.ts fully staged, b.ts partly, c.ts not at all.
    changes: {
      staged: [file("a.ts"), file("b.ts")],
      unstaged: [file("b.ts"), file("c.ts")],
      conflicted: [],
      advanced: emptyAdvancedState,
    },
    selectedFile: { path: "a.ts", source: "staged" },
  });
  useUi.setState({
    menu: null,
    confirm: null,
    leftTab: "history",
    stackedReview: null,
    changesAll: false,
    fileListView: FileListView.Path,
    changesView: ChangesView.Include,
    fileListSort: FileListSort.Path,
    stagingGroupBy: StagingGroupBy.StagedUnstaged,
    stagingOrder: StagingOrder.UnstagedFirst,
    trackedOrder: TrackedOrder.TrackedFirst,
    collapsedStagingSections: {},
  });
  useTerminalAgents.setState({ agents: [], loading: false, error: null, loadAgents: vi.fn(async () => {}) });
  useAcpAgents.setState({ agents: [], loading: false, error: null, loadAgents: vi.fn(async () => {}) });
});

const box = (path: string) => screen.getByRole("checkbox", { name: new RegExp(`(Include|Exclude) ${path}`) });

describe("WorkingInspector — Include view", () => {
  it("blocks Include actions while a diff draft is dirty", () => {
    useRepo.setState({ fileView: {
      surface: "diff", path: "b.ts", loading: false, error: null, content: null,
      edit: { draft: "changed", baseSize: 0, baseExpectedState: "s", saving: false, error: null },
    } });
    render(<WorkingInspector onOpenChanges={() => {}} />);
    expect(box("b.ts")).toBeDisabled();
    expect(box("c.ts")).toBeDisabled();
  });

  it("blocks Staging-area actions and guards Review all while a diff draft is dirty", () => {
    useUi.setState({ changesView: "staging", confirm: null });
    useRepo.setState({ fileView: {
      surface: "diff", path: "b.ts", loading: false, error: null, content: null,
      edit: { draft: "changed", baseSize: 0, baseExpectedState: "s", saving: false, error: null },
    } });
    const onOpenChanges = vi.fn();
    render(<WorkingInspector onOpenChanges={onOpenChanges} />);
    expect(screen.getByRole("button", { name: "Stage all" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Unstage all" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Discard all/i })).toBeDisabled();
    for (const btn of screen.getAllByRole("button", { name: "Stage file" })) expect(btn).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /review all/i }));
    expect(onOpenChanges).not.toHaveBeenCalled();
    const confirm = useUi.getState().confirm;
    expect(confirm).toBeTruthy();
    confirm!.onConfirm();
    expect(useRepo.getState().fileView).toBeNull();
    expect(onOpenChanges).toHaveBeenCalledWith(true);
  });

  it("lists every path once with its three-state checkbox", () => {
    render(<WorkingInspector onOpenChanges={() => {}} />);
    expect(screen.getByText("Changes (3)")).toBeInTheDocument();
    expect(box("a.ts")).toHaveAttribute("aria-checked", "true");
    expect(box("b.ts")).toHaveAttribute("aria-checked", "mixed");
    expect(box("c.ts")).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByText(/^Unstaged/)).not.toBeInTheDocument();
  });

  it("stages an excluded or partly included file and unstages an included one", async () => {
    render(<WorkingInspector onOpenChanges={() => {}} />);
    fireEvent.click(box("c.ts"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("stage_files", { path: "/repo", files: ["c.ts"] }),
    );
    fireEvent.click(box("b.ts"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("stage_files", { path: "/repo", files: ["b.ts"] }),
    );
    fireEvent.click(box("a.ts"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("unstage_files", { path: "/repo", files: ["a.ts"] }),
    );
  });

  it("switches to the Staging area sections without touching the index", () => {
    render(<WorkingInspector onOpenChanges={() => {}} />);
    invokeMock.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Staging area" }));
    expect(useUi.getState().changesView).toBe("staging");
    expect(screen.getByText("Unstaged (2)")).toBeInTheDocument();
    expect(screen.getByText("Staged (2)")).toBeInTheDocument();
    expect(invokeMock).not.toHaveBeenCalledWith("stage_files", expect.anything());
    expect(invokeMock).not.toHaveBeenCalledWith("unstage_files", expect.anything());
  });

  it("does not pre-highlight on the graph and toggles open/closed by path in Include view", async () => {
    const user = userEvent.setup();
    render(
      <WorkingInspector
        onOpenChanges={(all) => useUi.setState({ leftTab: "changes", changesAll: !!all })}
      />,
    );

    const rowA = screen.getByRole("button", { name: /a\.ts/ });
    expect(rowA).not.toHaveAttribute("aria-current");

    await user.click(rowA);
    expect(useUi.getState().leftTab).toBe("changes");
    expect(rowA).toHaveAttribute("aria-current", "true");

    // Re-clicking closes back to the graph.
    await user.click(rowA);
    expect(useUi.getState().leftTab).toBe("history");
    expect(rowA).not.toHaveAttribute("aria-current");

    // Partially staged b.ts toggles closed in Include view even if selectedFile came from the opposite bucket.
    act(() => {
      useUi.setState({ leftTab: "changes", changesAll: false });
      useRepo.setState({ selectedFile: { path: "b.ts", source: "staged" } });
    });
    const rowB = screen.getByRole("button", { name: /b\.ts/ });
    expect(rowB).toHaveAttribute("aria-current", "true");
    await user.click(rowB);
    expect(useUi.getState().leftTab).toBe("history");
  });

  it("sorts Include view by Name in List view and hides grouping/order in the display popover", async () => {
    const user = userEvent.setup();
    useRepo.setState({
      changes: {
        staged: [],
        unstaged: [file("docs/zebra.md"), file("src/alpha.ts")],
        conflicted: [],
        advanced: emptyAdvancedState,
      },
      selectedFile: null,
    });
    render(<WorkingInspector onOpenChanges={() => {}} />);

    const before = screen.getAllByRole("listitem").map((el) => el.textContent);
    expect(before[0]).toContain("zebra.md");

    await user.click(screen.getByRole("button", { name: "Display options: List" }));
    expect(await screen.findByRole("group", { name: "View" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Group by" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Order" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Name" }));
    const after = screen.getAllByRole("listitem").map((el) => el.textContent);
    expect(after[0]).toContain("alpha.ts");
    expect(after[1]).toContain("zebra.md");
  });
});
