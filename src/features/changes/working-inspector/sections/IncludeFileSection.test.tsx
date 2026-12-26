import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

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

describe("WorkingInspector — Include view", () => {
  it("says that ticking stages, and names each checkbox by what it does", () => {
    const hint = "Ticked changes are staged and go into the next commit.";
    render(<WorkingInspector onOpenChanges={vi.fn()} />);
    expect(screen.getByText(hint)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Unstage a.ts" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Stage b.ts for the next commit" })).toBePartiallyChecked();
    expect(screen.getByRole("checkbox", { name: "Stage c.ts for the next commit" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Stage all" })).toBePartiallyChecked();

    fireEvent.click(screen.getByRole("button", { name: "Staging area" }));
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
  });

  it("counts a partly staged file against HEAD, and only its unstaged lines in the Staging area", () => {
    const { changes } = useRepo.getState();
    const partly = { ...file("b.ts"), add: 1, del: 1, headCounts: { add: 7, del: 5, binary: false } };
    useRepo.setState({ changes: { ...changes, unstaged: [partly] } });
    render(<WorkingInspector onOpenChanges={vi.fn()} />);
    expect(screen.getByRole("button", { name: /^b\.ts/ })).toHaveTextContent(/\+7\s*−5/);

    fireEvent.click(screen.getByRole("button", { name: "Staging area" }));
    for (const row of screen.getAllByRole("button", { name: /^b\.ts/ })) expect(row).not.toHaveTextContent("+7");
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
});
