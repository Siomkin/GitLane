import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const guardedMocks = vi.hoisted(() => ({ selectWipGuarded: vi.fn() }));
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

  it("jumps to WIP via selectWipGuarded and expands to Details", () => {
    useUi.setState({ rightTab: "files", rightPanelCollapsed: true });
    render(<RightPanelRail />);

    fireEvent.click(screen.getByRole("button", { name: "Working changes" }));
    expect(guardedMocks.selectWipGuarded).toHaveBeenCalledTimes(1);
    expect(useUi.getState().rightTab).toBe("details");
    expect(useUi.getState().rightPanelCollapsed).toBe(false);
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
