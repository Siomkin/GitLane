import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const guardedMocks = vi.hoisted(() => ({
  selectWipGuarded: vi.fn((onProceed?: () => void) => {
    onProceed?.();
    return Promise.resolve();
  }),
}));
vi.mock("@/store/guardedExits", () => ({
  selectWipGuarded: guardedMocks.selectWipGuarded,
}));

import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { RightPanelRail } from "./RightPanelRail";

const emptyAdvanced = {
  submodules: [],
  lfs: { detected: false, installed: null, issues: [] },
  sparseCheckout: { enabled: false, patterns: [], truncated: false },
};

describe("RightPanelRail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUi.setState({
      leftTab: "history",
      rightTab: "details",
      rightPanelCollapsed: true,
      selectionView: "merged",
    });
    useRepo.setState({
      wipSelected: false,
      selectedCommit: "4519048abcdef",
      selectedCommits: ["4519048abcdef"],
      selectionDiff: null,
      rangeSwapped: false,
      stashes: [],
      graph: {
        head: "4519048abcdef",
        laneCount: 1,
        wipLane: 0,
        truncated: false,
        edges: [],
        commits: [
          {
            id: "4519048abcdef",
            shortId: "4519048",
            summary: "feat: rail",
            body: "",
            authorName: "alice",
            authorEmail: "alice@example.com",
            timestamp: 1_700_000_000,
            parents: [],
            refs: [],
            lane: 0,
            row: 0,
          },
        ],
      },
      changes: {
        staged: [{ path: "a.ts", status: "M", add: 2, del: 1, binary: false }],
        unstaged: [
          { path: "a.ts", status: "M", add: 1, del: 0, binary: false },
          { path: "b.ts", status: "A", add: 5, del: 0, binary: false },
        ],
        conflicted: [],
        advanced: emptyAdvanced,
      },
      commitFiles: [
        { path: "src/a.ts", status: "M", add: 84, del: 19, binary: false },
        { path: "src/b.ts", status: "A", add: 0, del: 0, binary: true },
      ],
    });
  });

  it("shows WIP distinct count, Details changed-file count, clean Files icon, and commit diff stats", () => {
    render(<RightPanelRail />);

    const wipBtn = screen.getByRole("button", { name: "Working changes" });
    const detailsBtn = screen.getByRole("button", { name: "Commit details" });
    const filesBtn = screen.getByRole("button", { name: "Repository files" });

    expect(wipBtn).toHaveTextContent("2");
    expect(detailsBtn).toHaveTextContent("2");
    expect(detailsBtn).toHaveAttribute("aria-pressed", "true");
    // Files tab opens the repo tree browser and never shows a commit-diff badge.
    expect(filesBtn.textContent).toBe("");

    expect(screen.getByText("+84")).toBeInTheDocument();
    expect(screen.getByText("-19")).toBeInTheDocument();
    expect(screen.getByText("4519")).toBeInTheDocument();
  });

  it("expands on expand button click without changing the active tab", () => {
    useUi.setState({ rightTab: "files", rightPanelCollapsed: true });
    render(<RightPanelRail />);

    fireEvent.click(screen.getByRole("button", { name: "Expand inspector panel" }));
    expect(useUi.getState().rightPanelCollapsed).toBe(false);
    expect(useUi.getState().rightTab).toBe("files");
  });

  it("jumps to WIP via selectWipGuarded and expands only when confirmed", () => {
    useUi.setState({ rightTab: "files", rightPanelCollapsed: true });
    render(<RightPanelRail />);

    // Cancelling the dirty-draft guard must leave tab and collapsed state untouched.
    guardedMocks.selectWipGuarded.mockImplementationOnce(() => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Working changes" }));
    expect(guardedMocks.selectWipGuarded).toHaveBeenCalledTimes(1);
    expect(useUi.getState().rightTab).toBe("files");
    expect(useUi.getState().rightPanelCollapsed).toBe(true);

    // Confirming invokes the callback, switching to Details and expanding.
    fireEvent.click(screen.getByRole("button", { name: "Working changes" }));
    expect(guardedMocks.selectWipGuarded).toHaveBeenCalledTimes(2);
    expect(useUi.getState().rightTab).toBe("details");
    expect(useUi.getState().rightPanelCollapsed).toBe(false);
  });

  it("uses accumulated range files keyed by ordered endpoints rather than merged selectionDiff", async () => {
    const fetchRangeFiles = vi.fn(async (base: string, head: string) => {
      const result =
        base === "c-old" && head === "c-new"
          ? {
              ahead: 3,
              behind: 0,
              add: 40,
              del: 7,
              files: [
                { path: "range-1.ts", status: "M" as const, add: 30, del: 7, binary: false },
                { path: "range-2.ts", status: "A" as const, add: 10, del: 0, binary: false },
              ],
            }
          : {
              ahead: 0,
              behind: 3,
              add: 0,
              del: 40,
              files: [{ path: "swapped.ts", status: "D" as const, add: 0, del: 40, binary: false }],
            };
      useRepo.setState({
        rangeFiles: {
          repoPath: "/repo",
          base,
          head,
          files: result.files,
          spanned: result.ahead + result.behind,
          loading: false,
          error: null,
        },
      });
      return result;
    });

    useUi.setState({ selectionView: "range", rightTab: "details", rightPanelCollapsed: true });
    useRepo.setState({
      rangeFiles: null,
      summary: {
        path: "/repo",
        workdir: "/repo",
        headBranch: "main",
        headOid: "c-new",
        detached: false,
        unborn: false,
        isWorktree: false,
      },
      selectedCommit: "c-new",
      selectedCommits: ["c-new", "c-old"],
      rangeSwapped: false,
      fetchRangeFiles,
      // Merged selectionDiff has different stats to prove the rail reads range files instead.
      selectionDiff: {
        commits: ["c-new", "c-old"],
        files: [{ path: "merged.ts", status: "M", add: 999, del: 888, binary: false }],
        loading: false,
        error: null,
      },
      graph: {
        head: "c-new",
        laneCount: 1,
        wipLane: 0,
        truncated: false,
        edges: [],
        commits: [
          {
            id: "c-new",
            shortId: "cnew123",
            summary: "newer",
            body: "",
            authorName: "alice",
            authorEmail: "alice@example.com",
            timestamp: 1_700_000_200,
            parents: ["c-mid"],
            refs: [],
            lane: 0,
            row: 0,
          },
          {
            id: "c-old",
            shortId: "cold123",
            summary: "older",
            body: "",
            authorName: "alice",
            authorEmail: "alice@example.com",
            timestamp: 1_700_000_100,
            parents: [],
            refs: [],
            lane: 0,
            row: 1,
          },
        ],
      },
    });

    const { rerender } = render(<RightPanelRail />);

    await waitFor(() => {
      expect(screen.getByText("+40")).toBeInTheDocument();
      expect(screen.getByText("-7")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Commit details" })).toHaveTextContent("2");
    expect(screen.getByText("2..")).toBeInTheDocument();
    expect(screen.queryByText("+999")).not.toBeInTheDocument();

    // Swapping range direction fetches the reversed endpoints and updates rail stats.
    useRepo.setState({ rangeSwapped: true });
    rerender(<RightPanelRail />);

    await waitFor(() => {
      expect(screen.getByText("-40")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Commit details" })).toHaveTextContent("1");
    expect(fetchRangeFiles).toHaveBeenCalledWith("c-old", "c-new");
    expect(fetchRangeFiles).toHaveBeenCalledWith("c-new", "c-old");
  });

  it("jumps directly to the Details tab and expands", () => {
    useUi.setState({ rightTab: "files", rightPanelCollapsed: true });
    render(<RightPanelRail />);

    fireEvent.click(screen.getByRole("button", { name: "Commit details" }));
    expect(useUi.getState().rightTab).toBe("details");
    expect(useUi.getState().rightPanelCollapsed).toBe(false);
  });

  it("jumps directly to the Files tab and expands", () => {
    render(<RightPanelRail />);

    fireEvent.click(screen.getByRole("button", { name: "Repository files" }));
    expect(useUi.getState().rightTab).toBe("files");
    expect(useUi.getState().rightPanelCollapsed).toBe(false);
  });

  it("renders stash identity when a stash is selected and omits +0/-0 for binary-only commits", () => {
    useRepo.setState({
      selectedCommit: "stash-oid-1",
      selectedCommits: ["stash-oid-1"],
      stashes: [
        {
          index: 0,
          oid: "stash-oid-1",
          message: "WIP on main",
          timestamp: 1_700_000_000,
          baseOid: null,
          baseTimestamp: null,
          context: [],
        },
      ],
      commitFiles: [{ path: "logo.png", status: "A", add: 0, del: 0, binary: true }],
    });
    render(<RightPanelRail />);

    expect(screen.getByText("S#0")).toBeInTheDocument();
    expect(screen.queryByText("+0")).not.toBeInTheDocument();
    expect(screen.queryByText("-0")).not.toBeInTheDocument();
  });
});
