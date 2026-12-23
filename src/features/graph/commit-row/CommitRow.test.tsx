import { Profiler } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitNode } from "@/lib/api";
import { beginBranchPointerDrag } from "@/hooks/branchPointerDrag";
import { useRepo } from "@/store/repo";
import { useUi, actionMenuOf, commitMenuOf, contextMenuOf, tagMenuOf, worktreeMenuOf } from "@/store/ui";
import { CommitRow } from ".";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  computeColumnLayout,
} from "@/features/graph/columns";
import { formatDate, formatFullDate } from "@/features/graph/rows/model/historyRowShared";

const commit = (over: Partial<CommitNode> = {}): CommitNode => ({
  id: "c1",
  shortId: "c1",
  summary: "a commit",
  body: "",
  authorName: "Ada",
  authorEmail: "ada@example.test",
  timestamp: 1,
  parents: [],
  lane: 0,
  row: 0,
  refs: [],
  ...over,
});

const baseProps = {
  currentBranch: "main",
  selected: false,
  focused: false,
  flash: false,
  dimmed: false,
  query: "",
  top: 0,
  rowHeight: 40,
  graphColW: 80,
  onSelect: () => {},
};

const realCheckoutBranch = useRepo.getState().checkoutBranch;
const realCheckoutRemoteBranch = useRepo.getState().checkoutRemoteBranch;
const realCheckoutDetached = useRepo.getState().checkoutDetached;

beforeEach(() => {
  useRepo.setState({
    summary: { path: "/work/repo", workdir: "/work/repo", headBranch: "main", headOid: null, detached: false, unborn: false, isWorktree: false },
    worktrees: [],
    dirtyWorktrees: [],
    branches: [],
    selectedCommits: [],
    checkoutBranch: realCheckoutBranch,
    checkoutRemoteBranch: realCheckoutRemoteBranch,
    checkoutDetached: realCheckoutDetached,
  });
  useUi.setState({
    menu: null,
    draggingFrom: null,
  });
});

// The drag is a pointer gesture now (issue #717's native file drag disabled
// HTML5 dnd): arm the controller directly and drive it with bubbling pointer
// events through the rendered rows/pills.
const stubPointerDown = (): ReactPointerEvent<HTMLElement> =>
  ({
    button: 0,
    clientX: 5,
    clientY: 5,
    stopPropagation: () => {},
  }) as unknown as ReactPointerEvent<HTMLElement>;

/** A real drag's release leaves a click-swallow armed for the click the browser
 * synthesizes after pointerup (removed on the next pointerdown — every real
 * interaction begins with one). Tests that click *without* a pointerdown after
 * a drag release call this to close the gesture boundary. */
const closeGestureBoundary = () => {
  fireEvent.pointerDown(document.body, { clientX: 0, clientY: 0 });
  fireEvent.pointerUp(document.body, { clientX: 0, clientY: 0 });
};

describe("CommitRow ref pills", () => {
  it("marks a branch checked out in another worktree with the worktree tooltip", () => {
    useRepo.setState({
      worktrees: [{ name: "repo-feature", path: "/work/repo-feature", branch: "feature", isMain: false, bare: false, prunable: false, locked: false }],
    });
    render(<CommitRow {...baseProps} commit={commit({ refs: [{ name: "feature", kind: "branch" }] })} />);
    expect(screen.getByTitle("feature — checked out in worktree: repo-feature")).toBeInTheDocument();
  });

  it("disambiguates a colliding worktree leaf with its parent directory", () => {
    // Agent tools nest every worktree under `<id>/<repo>`, so the raw leaf
    // ("GitLane") names nothing — the tooltip must carry the parent segment.
    useRepo.setState({
      worktrees: [
        { name: "GitLane", path: "/u/.codex/worktrees/8867/GitLane", branch: "feature", isMain: false, bare: false, prunable: false, locked: false },
        { name: "GitLane", path: "/u/.codex/worktrees/52c5/GitLane", branch: null, isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    render(<CommitRow {...baseProps} commit={commit({ refs: [{ name: "feature", kind: "branch" }] })} />);
    expect(screen.getByTitle("feature — checked out in worktree: 8867/GitLane")).toBeInTheDocument();
  });

  it("updates the worktree glyph live when the worktree binding changes", () => {
    render(<CommitRow {...baseProps} commit={commit({ refs: [{ name: "feature", kind: "branch" }] })} />);
    expect(screen.queryByTitle(/checked out in worktree/i)).not.toBeInTheDocument();

    act(() => {
      useRepo.setState({
        worktrees: [{ name: "repo-feature", path: "/work/repo-feature", branch: "feature", isMain: false, bare: false, prunable: false, locked: false }],
      });
    });
    expect(screen.getByTitle("feature — checked out in worktree: repo-feature")).toBeInTheDocument();

    act(() => {
      useRepo.setState({ worktrees: [] });
    });
    expect(screen.queryByTitle(/checked out in worktree/i)).not.toBeInTheDocument();
  });

  it("shows a worktree pill for a detached worktree parked on the commit", () => {
    useRepo.setState({
      worktrees: [
        { name: "repo-wt", path: "/work/repo-wt", branch: null, head: "c1", isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    render(<CommitRow {...baseProps} commit={commit()} />);
    const pill = screen.getByTitle("Worktree (detached): /work/repo-wt");
    expect(pill).toHaveTextContent("repo-wt");
    expect(pill).toHaveClass("bg-[var(--pill)]");
  });

  it("shows no worktree pill on other commits or for branch-holding worktrees", () => {
    useRepo.setState({
      worktrees: [
        // Parked elsewhere — not this row's commit.
        { name: "elsewhere", path: "/work/elsewhere", branch: null, head: "c9", isMain: false, bare: false, prunable: false, locked: false },
        // Has a branch — surfaces through the branch pill's glyph, not this pill.
        { name: "repo-feature", path: "/work/repo-feature", branch: "feature", head: "c1", isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    render(<CommitRow {...baseProps} commit={commit()} />);
    expect(screen.queryByTitle(/Worktree \(detached\)/)).not.toBeInTheDocument();
  });

  it("shows no worktree pill for the open worktree's own detached HEAD", () => {
    // The open checkout (summary workdir /work/repo) is itself detached on this
    // commit — the graph's HEAD marker already says "you are here", so a pill
    // would duplicate it. Only *other* detached worktrees earn one.
    useRepo.setState({
      worktrees: [{ name: "repo", path: "/work/repo", branch: null, head: "c1", isMain: false, bare: false, prunable: false, locked: false }],
    });
    render(<CommitRow {...baseProps} commit={commit()} />);
    expect(screen.queryByTitle(/Worktree \(detached\)/)).not.toBeInTheDocument();
  });

  it("shows one pill per detached worktree parked on the same commit", () => {
    useRepo.setState({
      worktrees: [
        { name: "wt-a", path: "/work/wt-a", branch: null, head: "c1", isMain: false, bare: false, prunable: false, locked: false },
        { name: "wt-b", path: "/work/wt-b", branch: null, head: "c1", isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    render(<CommitRow {...baseProps} commit={commit()} />);
    expect(screen.getByTitle("Worktree (detached): /work/wt-a")).toBeInTheDocument();
    expect(screen.getByTitle("Worktree (detached): /work/wt-b")).toBeInTheDocument();
  });

  it("dots only the detached worktree that has uncommitted work", () => {
    // Agent worktrees are detached on purpose, so this pill is where unsaved
    // work in an agent's checkout becomes visible without opening it.
    useRepo.setState({
      worktrees: [
        { name: "wt-a", path: "/work/wt-a", branch: null, head: "c1", isMain: false, bare: false, prunable: false, locked: false },
        { name: "wt-b", path: "/work/wt-b", branch: null, head: "c1", isMain: false, bare: false, prunable: false, locked: false },
      ],
      dirtyWorktrees: ["/work/wt-b"],
    });
    render(<CommitRow {...baseProps} commit={commit()} />);
    expect(screen.getByTitle("Worktree (detached): /work/wt-a")).toBeInTheDocument();
    const dirty = screen.getByTitle("Worktree (detached): /work/wt-b — uncommitted changes");
    expect(dirty.querySelector("[data-dirty-dot]")).not.toBeNull();
    expect(Array.from(document.querySelectorAll("[data-dirty-dot]"))).toHaveLength(1);
  });

  it("labels the checked-out commit with a HEAD pill while detached", () => {
    // No branch ref carries the ✓ when HEAD is detached, and the open
    // worktree's own pill is excluded above — without this the commit the user
    // is sitting on would be completely unlabelled.
    useRepo.setState({
      summary: { path: "/work/repo", workdir: "/work/repo", headBranch: null, headOid: "c1", detached: true, unborn: false, isWorktree: false },
    });
    render(<CommitRow {...baseProps} currentBranch={null} commit={commit()} />);
    expect(screen.getByTitle("Detached HEAD — no branch checked out")).toHaveTextContent("detached HEAD");
  });

  it("shows no HEAD pill on other commits while detached", () => {
    useRepo.setState({
      summary: { path: "/work/repo", workdir: "/work/repo", headBranch: null, headOid: "c9", detached: true, unborn: false, isWorktree: false },
    });
    render(<CommitRow {...baseProps} currentBranch={null} commit={commit()} />);
    expect(screen.queryByTitle(/Detached HEAD/)).not.toBeInTheDocument();
  });

  it("shows no HEAD pill when HEAD is on a branch (the branch pill carries the ✓)", () => {
    useRepo.setState({
      summary: { path: "/work/repo", workdir: "/work/repo", headBranch: "main", headOid: "c1", detached: false, unborn: false, isWorktree: false },
    });
    render(<CommitRow {...baseProps} commit={commit({ refs: [{ name: "main", kind: "branch" }] })} />);
    expect(screen.queryByTitle(/Detached HEAD/)).not.toBeInTheDocument();
  });

  it("right-clicking the detached worktree pill opens the worktree menu, not the commit menu", () => {
    useRepo.setState({
      worktrees: [
        { name: "repo-wt", path: "/work/repo-wt", branch: null, head: "c1", isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    render(<CommitRow {...baseProps} commit={commit()} />);
    fireEvent.contextMenu(screen.getByTitle("Worktree (detached): /work/repo-wt"));
    expect(worktreeMenuOf(useUi.getState())).toMatchObject({
      path: "/work/repo-wt",
      name: "repo-wt",
      isMain: false,
    });
    expect(commitMenuOf(useUi.getState())).toBeNull();
  });

  it("double-clicks a remote-only ref into a local tracking checkout", async () => {
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out feature");
    const checkoutBranch = vi.fn().mockResolvedValue("detached");
    useRepo.setState({
      branches: [
        {
          name: "origin/feature",
          kind: "remote",
          target: "c1",
          isHead: false,
          upstream: null,
          remote: "origin",
        },
      ],
      checkoutBranch,
      checkoutRemoteBranch,
    });

    render(<CommitRow {...baseProps} commit={commit({ refs: [{ name: "origin/feature", kind: "remote" }] })} />);
    fireEvent.doubleClick(screen.getByTitle("origin/feature"));

    await waitFor(() => expect(checkoutRemoteBranch).toHaveBeenCalledWith("origin", "feature"));
    expect(checkoutBranch).not.toHaveBeenCalled();
  });

  it("double-clicks an ahead remote ref into its existing local branch", async () => {
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out feature");
    const checkoutBranch = vi.fn().mockResolvedValue("detached");
    useRepo.setState({
      branches: [
        {
          name: "feature",
          kind: "local",
          target: "c0",
          isHead: false,
          upstream: "origin/feature",
          remote: null,
        },
        {
          name: "origin/feature",
          kind: "remote",
          target: "c1",
          isHead: false,
          upstream: null,
          remote: "origin",
        },
      ],
      checkoutBranch,
      checkoutRemoteBranch,
    });

    render(<CommitRow {...baseProps} commit={commit({ refs: [{ name: "origin/feature", kind: "remote" }] })} />);
    fireEvent.doubleClick(screen.getByTitle("origin/feature"));

    await waitFor(() => expect(checkoutRemoteBranch).toHaveBeenCalledWith("origin", "feature"));
    expect(checkoutBranch).not.toHaveBeenCalled();
  });

  it("double-clicks an unconfigured git-svn remote pill into checkoutRemoteBranch", async () => {
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out release");
    const checkoutBranch = vi.fn().mockResolvedValue("Checked out");
    const checkoutDetached = vi.fn().mockResolvedValue("Checked out detached");
    useRepo.setState({
      branches: [
        {
          name: "origin/release",
          kind: "remote",
          target: "c1",
          isHead: false,
          upstream: null,
          remote: null,
        },
      ],
      checkoutBranch,
      checkoutRemoteBranch,
      checkoutDetached,
    });

    render(<CommitRow {...baseProps} commit={commit({ refs: [{ name: "origin/release", kind: "remote" }] })} />);
    fireEvent.doubleClick(screen.getByTitle("origin/release"));

    await waitFor(() => expect(checkoutRemoteBranch).toHaveBeenCalledWith("origin", "release"));
    expect(checkoutBranch).not.toHaveBeenCalled();
    expect(checkoutDetached).not.toHaveBeenCalled();
  });

  it("falls back to checkoutDetached instead of checkoutBranch when double-clicking a remote pill without a candidate", async () => {
    const checkoutRemoteBranch = vi.fn().mockResolvedValue("Checked out");
    const checkoutBranch = vi.fn().mockResolvedValue("Checked out");
    const checkoutDetached = vi.fn().mockResolvedValue("Checked out origin/orphan (detached)");
    useRepo.setState({
      branches: [],
      checkoutBranch,
      checkoutRemoteBranch,
      checkoutDetached,
    });

    render(<CommitRow {...baseProps} commit={commit({ refs: [{ name: "origin/orphan", kind: "remote" }] })} />);
    fireEvent.doubleClick(screen.getByTitle("origin/orphan"));

    await waitFor(() =>
      expect(checkoutDetached).toHaveBeenCalledWith("refs/remotes/origin/orphan", {
        ref: "origin/orphan",
        kind: "remote",
        label: "origin/orphan",
      }),
    );
    expect(checkoutBranch).not.toHaveBeenCalled();
    expect(checkoutRemoteBranch).not.toHaveBeenCalled();
  });

  it("opens the branch context menu from a pill without opening the commit menu", () => {
    render(<CommitRow {...baseProps} commit={commit({ refs: [{ name: "feature", kind: "branch" }] })} />);
    fireEvent.contextMenu(screen.getByText("feature"));

    expect(contextMenuOf(useUi.getState())).toMatchObject({ branch: "feature", isCurrent: false });
    // stopPropagation keeps the row's commit menu closed.
    expect(commitMenuOf(useUi.getState())).toBeNull();
  });

  it("opens the tag menu from a tag pill with its peeled commit and exact ref target", () => {
    render(
      <CommitRow
        {...baseProps}
        commit={commit({ refs: [{ name: "v1.0", kind: "tag", targetOid: "tag-object-1" }] })}
      />,
    );
    fireEvent.contextMenu(screen.getByText("v1.0"));

    expect(tagMenuOf(useUi.getState())).toMatchObject({
      name: "v1.0",
      sha: "c1",
      refOid: "tag-object-1",
    });
    expect(commitMenuOf(useUi.getState())).toBeNull();
  });

  it("starts a local-branch drag from a branch pill and declares the payload", () => {
    render(<CommitRow {...baseProps} commit={commit({ refs: [{ name: "feature", kind: "branch" }] })} />);
    const pill = screen.getByText("feature");
    // Pointer gesture: press, move past the threshold → drag starts.
    fireEvent.pointerDown(pill, { button: 0, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(pill, { clientX: 30, clientY: 30 });

    expect(useUi.getState().draggingFrom).toEqual({ name: "feature", kind: "local" });
    // The plain-text ref name moved off the dataTransfer payload onto the
    // target attributes the pointer controller hit-tests (issue #717).
    expect(pill.closest("[data-branch-drop-target]")).toHaveAttribute("data-target-name", "feature");

    fireEvent.pointerUp(pill, { clientX: 30, clientY: 30 });
    closeGestureBoundary();
  });

  it("double-clicks a local branch pill straight into checkout", async () => {
    const checkoutBranch = vi.fn().mockResolvedValue("Checked out feature");
    const checkoutRemoteBranch = vi.fn();
    useRepo.setState({ checkoutBranch, checkoutRemoteBranch });

    render(<CommitRow {...baseProps} commit={commit({ refs: [{ name: "feature", kind: "branch" }] })} />);
    fireEvent.doubleClick(screen.getByText("feature"));

    await waitFor(() => expect(checkoutBranch).toHaveBeenCalledWith("feature"));
    expect(checkoutRemoteBranch).not.toHaveBeenCalled();
  });
});

describe("CommitRow grouped refs", () => {
  const groupedCommit = () =>
    commit({
      refs: [
        { name: "main", kind: "branch" },
        { name: "origin/main", kind: "remote" },
      ],
    });

  it("collapses an in-sync local + remote into one pill and splits it on click", () => {
    render(<CommitRow {...baseProps} commit={groupedCommit()} />);

    // Collapsed: one combined pill, no individual origin/main pill.
    const combined = screen.getByTitle("main — local + 1 remote in sync (click to split)");
    expect(screen.queryByTitle("origin/main")).not.toBeInTheDocument();

    fireEvent.click(combined);

    // Split: the individual pills plus the recombine chevron.
    expect(screen.getByTitle("origin/main")).toBeInTheDocument();
    expect(screen.getByTitle("main")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Combine local + remote"));
    expect(screen.queryByTitle("origin/main")).not.toBeInTheDocument();
  });

  it("keeps keyboard focus in a dimmed branch cell when splitting and recombining", () => {
    const columnLayout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, branchTag: true },
      { ...DEFAULT_GRAPH_COLUMN_WIDTHS, branchTag: 200 },
      90,
    );
    const onSelect = vi.fn();
    render(
      <CommitRow {...baseProps} dimmed columnLayout={columnLayout} onSelect={onSelect} commit={groupedCommit()} />,
    );
    const title = "main — local + 1 remote in sync (click to split)";
    const pill = screen.getByTitle(title);
    pill.focus();
    fireEvent.keyDown(pill, { key: "Enter" });
    const chevron = screen.getByTitle("Combine local + remote");
    expect(chevron).toHaveFocus();
    fireEvent.keyDown(chevron, { key: " " });
    expect(screen.getByTitle(title)).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("splitting the pill never selects the row or checks anything out", () => {
    const onSelect = vi.fn();
    const checkoutBranch = vi.fn();
    useRepo.setState({ checkoutBranch });
    render(<CommitRow {...baseProps} onSelect={onSelect} commit={groupedCommit()} />);

    fireEvent.click(screen.getByTitle("main — local + 1 remote in sync (click to split)"));

    expect(onSelect).not.toHaveBeenCalled();
    expect(checkoutBranch).not.toHaveBeenCalled();
  });

  it("right-clicking the collapsed pill opens the LOCAL branch's context menu", () => {
    render(<CommitRow {...baseProps} commit={groupedCommit()} />);
    fireEvent.contextMenu(screen.getByTitle("main — local + 1 remote in sync (click to split)"));

    expect(contextMenuOf(useUi.getState())).toMatchObject({ branch: "main", isCurrent: true });
    expect(commitMenuOf(useUi.getState())).toBeNull();
  });

  it("shows the worktree glyph on the collapsed pill when its local branch lives elsewhere", () => {
    // A non-current grouped branch checked out in another worktree: the
    // collapsed pill swaps the branch-fork glyph (r=3 circles) for the
    // worktree TreeIcon (r=2.5 circles).
    useRepo.setState({
      worktrees: [{ name: "repo-feature", path: "/work/repo-feature", branch: "feature", isMain: false, bare: false, prunable: false, locked: false }],
    });
    render(
      <CommitRow
        {...baseProps}
        commit={commit({
          refs: [
            { name: "feature", kind: "branch" },
            { name: "origin/feature", kind: "remote" },
          ],
        })}
      />,
    );

    const collapsed = screen.getByTitle(
      "feature — local + 1 remote in sync (click to split), checked out in worktree: repo-feature",
    );
    expect(collapsed.querySelector('circle[r="2.5"]')).not.toBeNull();
    expect(collapsed.querySelector('circle[r="3"]')).toBeNull();
    // Clean worktree — no dot.
    expect(document.querySelector("[data-dirty-dot]")).toBeNull();
  });

  it("dots the pill when the branch's other worktree has uncommitted work", () => {
    useRepo.setState({
      worktrees: [{ name: "repo-feature", path: "/work/repo-feature", branch: "feature", isMain: false, bare: false, prunable: false, locked: false }],
      dirtyWorktrees: ["/work/repo-feature"],
    });
    render(
      <CommitRow {...baseProps} commit={commit({ refs: [{ name: "feature", kind: "branch" }] })} />,
    );

    const pill = screen.getByTitle("feature — checked out in worktree: repo-feature — uncommitted changes");
    expect(pill.querySelector("[data-dirty-dot]")).not.toBeNull();
  });

  it("keeps the dirty dot between the branch name and the remote chip", () => {
    // The collapsed pill already ends in a remote-count chip; the dot must sit
    // before it (and neither may be squeezed by a long branch name — both are
    // shrink-0, the name truncates instead).
    useRepo.setState({
      worktrees: [{ name: "repo-feature", path: "/work/repo-feature", branch: "feature", isMain: false, bare: false, prunable: false, locked: false }],
      dirtyWorktrees: ["/work/repo-feature"],
    });
    render(
      <CommitRow
        {...baseProps}
        commit={commit({
          refs: [
            { name: "feature", kind: "branch" },
            { name: "origin/feature", kind: "remote" },
          ],
        })}
      />,
    );

    const pill = screen.getByTitle(
      "feature — local + 1 remote in sync (click to split), checked out in worktree: repo-feature — uncommitted changes",
    );
    const children = Array.from(pill.children);
    const dot = pill.querySelector("[data-dirty-dot]")!;
    const remoteChip = pill.querySelector("[aria-label='1 remote']")!;
    expect(children.indexOf(dot)).toBeGreaterThan(children.indexOf(pill.querySelector("span.truncate")!));
    expect(children.indexOf(dot)).toBeLessThan(children.indexOf(remoteChip));
    expect(dot.className).toContain("shrink-0");
    expect(remoteChip.className).toContain("shrink-0");
  });

  it("drags the collapsed pill as the local branch", () => {
    render(<CommitRow {...baseProps} commit={groupedCommit()} />);
    const pill = screen.getByTitle("main — local + 1 remote in sync (click to split)");
    fireEvent.pointerDown(pill, { button: 0, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(pill, { clientX: 30, clientY: 30 });
    expect(useUi.getState().draggingFrom).toEqual({ name: "main", kind: "local" });
    fireEvent.pointerUp(pill, { clientX: 30, clientY: 30 });
    closeGestureBoundary();
  });
});

describe("CommitRow row behavior", () => {
  it("selects with modifier flags on click", () => {
    const onSelect = vi.fn();
    render(<CommitRow {...baseProps} onSelect={onSelect} commit={commit()} />);

    fireEvent.click(screen.getByText("a commit"), { shiftKey: true });
    expect(onSelect).toHaveBeenCalledWith("c1", { shift: true, additive: false });

    fireEvent.click(screen.getByText("a commit"), { metaKey: true });
    expect(onSelect).toHaveBeenLastCalledWith("c1", { shift: false, additive: true });

    // ctrl is the Windows/Linux additive modifier — same flag as meta.
    fireEvent.click(screen.getByText("a commit"), { ctrlKey: true });
    expect(onSelect).toHaveBeenLastCalledWith("c1", { shift: false, additive: true });
  });

  it("selects from the keyboard with Enter and Space, carrying Shift and additive", () => {
    const onSelect = vi.fn();
    const { container } = render(<CommitRow {...baseProps} onSelect={onSelect} commit={commit()} />);
    const row = container.firstElementChild as HTMLElement;

    fireEvent.keyDown(row, { key: "Enter" });
    expect(onSelect).toHaveBeenLastCalledWith("c1", { shift: false, additive: false });

    onSelect.mockClear();
    fireEvent.keyDown(row, { code: "NumpadEnter", key: "Enter" });
    expect(onSelect).toHaveBeenLastCalledWith("c1", { shift: false, additive: false });

    fireEvent.keyDown(row, { key: " ", shiftKey: true });
    expect(onSelect).toHaveBeenLastCalledWith("c1", { shift: true, additive: false });

    // ⌘/Ctrl+Space stays the keyboard twin of ⌘-click additive select.
    fireEvent.keyDown(row, { key: " ", metaKey: true });
    expect(onSelect).toHaveBeenLastCalledWith("c1", { shift: false, additive: true });

    // ⌘/Ctrl+Enter is the global Review shortcut (GL-346) — the row must leave
    // that one chord alone rather than preventDefault it.
    onSelect.mockClear();
    const modEnter = fireEvent.keyDown(row, { key: "Enter", metaKey: true });
    expect(onSelect).not.toHaveBeenCalled();
    expect(modEnter).toBe(true);
    fireEvent.keyDown(row, { key: "Enter", ctrlKey: true });
    expect(onSelect).not.toHaveBeenCalled();

    // Other keys and Alt-modified Enter/Space are ignored so arrow navigation
    // and custom global shortcuts can run unimpeded.
    onSelect.mockClear();
    fireEvent.keyDown(row, { key: "ArrowDown" });
    expect(fireEvent.keyDown(row, { code: "Enter", key: "Enter", altKey: true })).toBe(true);
    expect(fireEvent.keyDown(row, { code: "Space", key: " ", altKey: true })).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("opens the commit context menu for this row and selects it if unselected", () => {
    const onSelect = vi.fn();
    render(<CommitRow {...baseProps} onSelect={onSelect} commit={commit()} />);
    fireEvent.contextMenu(screen.getByText("a commit"));

    expect(commitMenuOf(useUi.getState())).toMatchObject({ sha: "c1", shortSha: "c1" });
    expect(onSelect).toHaveBeenCalledWith("c1", {});
  });

  it("keeps the existing multi-selection when right-clicking inside it", () => {
    const onSelect = vi.fn();
    useRepo.setState({ selectedCommits: ["c0", "c1"] });
    render(<CommitRow {...baseProps} onSelect={onSelect} commit={commit()} />);
    fireEvent.contextMenu(screen.getByText("a commit"));

    // The row is already part of the selection — no reselect that would
    // collapse the multi-selection down to one commit.
    expect(onSelect).not.toHaveBeenCalled();
    expect(commitMenuOf(useUi.getState())).toMatchObject({ sha: "c1" });
  });

  it("accepts a dropped LOCAL branch and opens the action menu on this commit", () => {
    render(<CommitRow {...baseProps} commit={commit()} />);
    const row = screen.getByText("a commit");
    // A live gesture from a local branch, released over the row: the row
    // declares the target; the pointer controller opens the menu.
    beginBranchPointerDrag({
      source: { name: "feature", kind: "local" },
      event: stubPointerDown(),
    });
    fireEvent.pointerMove(row, { clientX: 30, clientY: 30 });
    fireEvent.pointerUp(row, { clientX: 70, clientY: 80 });

    expect(actionMenuOf(useUi.getState())).toMatchObject({
      from: { name: "feature", kind: "local" },
      to: { kind: "commit", sha: "c1", shortSha: "c1" },
    });
    expect(useUi.getState().draggingFrom).toBeNull();
    closeGestureBoundary();
  });

  it("ignores a dropped REMOTE ref — commits are never targets for read-only refs", () => {
    render(<CommitRow {...baseProps} commit={commit()} />);
    const row = screen.getByText("a commit");
    beginBranchPointerDrag({
      source: { name: "origin/feature", kind: "remote" },
      event: stubPointerDown(),
    });
    fireEvent.pointerMove(row, { clientX: 30, clientY: 30 });
    fireEvent.pointerUp(row, { clientX: 70, clientY: 80 });

    expect(actionMenuOf(useUi.getState())).toBeNull();
    // The gesture wrote draggingFrom at start and the rejected release cleared it.
    expect(useUi.getState().draggingFrom).toBeNull();
    closeGestureBoundary();
  });

  it("fades a dimmed row unless it is selected or focused", () => {
    const { container, rerender } = render(
      <CommitRow {...baseProps} dimmed commit={commit()} />,
    );
    expect((container.firstElementChild as HTMLElement).className).toContain("opacity-25");

    expect(container.firstElementChild).toHaveClass("focus-within:opacity-100");
    rerender(<CommitRow {...baseProps} dimmed selected commit={commit()} />);
    expect((container.firstElementChild as HTMLElement).className).not.toContain("opacity-25");

    rerender(<CommitRow {...baseProps} dimmed focused commit={commit()} />);
    expect((container.firstElementChild as HTMLElement).className).not.toContain("opacity-25");
  });

  it("does not re-render when a drag starts, and still opens the action menu on drop", () => {
    const onRender = vi.fn();
    render(
      <Profiler id="row" onRender={onRender}>
        <CommitRow {...baseProps} commit={commit()} />
      </Profiler>,
    );
    onRender.mockClear();

    act(() => useUi.getState().startDrag({ name: "feature", kind: "local" }));
    expect(onRender).not.toHaveBeenCalled();

    // A live gesture released over the passive row: the menu comes from the
    // controller's release-time hit-test, still without a row re-render.
    const row = screen.getByText("a commit");
    beginBranchPointerDrag({
      source: { name: "feature", kind: "local" },
      event: stubPointerDown(),
    });
    fireEvent.pointerMove(row, { clientX: 30, clientY: 30 });
    fireEvent.pointerUp(row, { clientX: 70, clientY: 80 });
    expect(onRender).not.toHaveBeenCalled();
    expect(actionMenuOf(useUi.getState())).toMatchObject({
      from: { name: "feature", kind: "local" },
      to: { sha: "c1" },
    });
    // The release leaves a click-swallow armed (the browser fires the click
    // synchronously with it). Close the gesture boundary the way any real
    // interaction would — the next pointerdown — so the swallow is retired.
    closeGestureBoundary();
  });

  it("relocates refs into the Branch / Tag column and shows Author and SHA when enabled", () => {
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, branchTag: true, author: true, sha: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      90,
    );
    render(
      <CommitRow
        {...baseProps}
        columnLayout={layout}
        commit={commit({
          shortId: "a4f92c1",
          authorName: "Alice Chen",
          refs: [{ name: "main", kind: "branch" }],
        })}
      />,
    );

    const branchCell = screen.getByTestId("commit-branch-cell");
    expect(branchCell).toHaveTextContent("main");
    // Only one ref pill — not duplicated inline in the commit message cell.
    expect(screen.getAllByText("main")).toHaveLength(1);
    expect(screen.getByTestId("commit-author-cell")).toHaveTextContent("Alice Chen");
    expect(screen.getByTestId("commit-sha-cell")).toHaveTextContent("a4f92c1");
  });

  it("omits NodeHoverCard and date cell when Graph and Date are hidden", () => {
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, graph: false, date: false },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      90,
    );
    render(<CommitRow {...baseProps} columnLayout={layout} commit={commit()} />);

    expect(screen.queryByTestId("node-hover-target")).not.toBeInTheDocument();
    expect(screen.queryByTestId("commit-date-cell")).not.toBeInTheDocument();
  });

  it("applies the saved Author width even when Commit message is hidden", () => {
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, message: false, author: true },
      { ...DEFAULT_GRAPH_COLUMN_WIDTHS, author: 184 },
      90,
    );
    render(<CommitRow {...baseProps} columnLayout={layout} commit={commit({ authorName: "Alice" })} />);

    expect(screen.getByTestId("commit-author-cell")).toHaveStyle({ width: "184px" });
  });

  it("shows year-aware date text with a full timestamp title tooltip and omits title for invalid timestamps", () => {
    const currentYear = new Date().getFullYear();
    const priorYear = currentYear - 2;
    const currentYearTs = Math.floor(new Date(currentYear, 5, 22, 14, 35, 0).getTime() / 1000);
    const oldTs = Math.floor(new Date(priorYear, 5, 22, 14, 35, 0).getTime() / 1000);
    const customLayout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, author: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      90,
    );

    const { rerender } = render(<CommitRow {...baseProps} commit={commit({ timestamp: currentYearTs })} />);
    const currentDateCell = screen.getByTestId("commit-date-cell");
    expect(currentDateCell).toHaveTextContent(formatDate(currentYearTs));
    expect(currentDateCell).not.toHaveTextContent(String(currentYear));
    expect(currentDateCell).toHaveAttribute("title", formatFullDate(currentYearTs));

    rerender(<CommitRow {...baseProps} columnLayout={customLayout} commit={commit({ timestamp: oldTs })} />);
    const dateCell = screen.getByTestId("commit-date-cell");
    expect(dateCell).toHaveTextContent(formatDate(oldTs));
    expect(dateCell).toHaveTextContent(String(priorYear));
    expect(dateCell).toHaveAttribute("title", formatFullDate(oldTs));
    expect(dateCell).toHaveStyle({ width: `${DEFAULT_GRAPH_COLUMN_WIDTHS.date}px` });
    expect(dateCell).toHaveClass("overflow-hidden");
    expect(dateCell.querySelector("span")).toHaveClass("truncate");

    rerender(<CommitRow {...baseProps} commit={commit({ timestamp: Number.NaN })} />);
    expect(screen.getByTestId("commit-date-cell")).not.toHaveAttribute("title");
  });

  it("renders localized time alongside the date when dateShowTime is enabled", () => {
    const currentYear = new Date().getFullYear();
    const priorYear = currentYear - 2;
    const currentYearTs = Math.floor(new Date(currentYear, 5, 22, 14, 35, 0).getTime() / 1000);
    const oldTs = Math.floor(new Date(priorYear, 5, 22, 9, 5, 0).getTime() / 1000);

    const { rerender } = render(
      <CommitRow {...baseProps} dateShowTime commit={commit({ timestamp: currentYearTs })} />,
    );
    expect(screen.getByTestId("commit-date-cell")).toHaveTextContent(
      formatDate(currentYearTs, { showTime: true }),
    );

    rerender(<CommitRow {...baseProps} dateShowTime commit={commit({ timestamp: oldTs })} />);
    expect(screen.getByTestId("commit-date-cell")).toHaveTextContent(
      formatDate(oldTs, { showTime: true }),
    );
  });

  it("isolates bare rows with containment and omits branch-cell mask/expansion rules", () => {
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, branchTag: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      90,
    );
    render(
      <CommitRow
        {...baseProps}
        columnLayout={layout}
        commit={commit({ refs: [] })}
        detachedWorktrees={[]}
        isDetachedHead={false}
        showCommitNodeIcons={false}
      />,
    );

    const row = screen.getByRole("button");
    expect(row.className).toContain("[contain:layout_style_paint]");
    const branchCell = screen.getByTestId("commit-branch-cell");
    expect(branchCell.className).toBe("shrink-0");
    expect(branchCell).toBeEmptyDOMElement();
  });

  it("omits containment and keeps hover/focus expansion classes on ref-bearing rows", () => {
    const layout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, branchTag: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
      90,
    );
    const { container } = render(
      <CommitRow
        {...baseProps}
        columnLayout={layout}
        commit={commit({
          refs: [
            { name: "feature/very-long-branch-name-that-overflows-column", kind: "branch" },
            { name: "v1.2.3", kind: "tag" },
          ],
        })}
        detachedWorktrees={[]}
        isDetachedHead={false}
        showCommitNodeIcons
        identityColors={{}}
      />,
    );

    const row = container.firstElementChild as HTMLElement;
    expect(row.className).not.toContain("[contain:layout_style_paint]");
    const branchCell = screen.getByTestId("commit-branch-cell");
    expect(branchCell.className).toContain("hover:z-30");
    expect(branchCell.className).toContain("focus-within:z-30");
    expect(branchCell.className).toContain("[mask-image:");
    const inner = branchCell.firstElementChild;
    expect(inner?.className).toContain("has-[>*]:group-hover/branch:w-max");
    expect(inner?.className).toContain("has-[>*]:group-hover/branch:max-w-[min(520px,65vw)]");
    expect(inner?.className).toContain("has-[>*]:group-focus-within/branch:w-max");
    expect(inner?.className).toContain("has-[>*]:group-focus-within/branch:max-w-[min(520px,65vw)]");
    expect(screen.getByTestId("node-hover-target")).toBeInTheDocument();
  });

  it("keeps RefCluster store fallback active when hoisted ref props are omitted", () => {
    useRepo.setState({
      worktrees: [
        { name: "wt-fallback", path: "/work/wt-fallback", branch: null, head: "c1", isMain: false, bare: false, prunable: false, locked: false },
      ],
    });
    render(<CommitRow {...baseProps} commit={commit({ refs: [] })} />);
    expect(screen.getByTitle("Worktree (detached): /work/wt-fallback")).toBeInTheDocument();
    expect(screen.getByRole("button").className).not.toContain("[contain:layout_style_paint]");
  });

  it("updates mounted commit date text and tooltip immediately when locale prop changes", () => {
    const oldTs = Math.floor(new Date(2024, 5, 22, 14, 35, 0).getTime() / 1000);
    const { rerender } = render(
      <CommitRow {...baseProps} locale="en" commit={commit({ timestamp: oldTs })} />,
    );
    const dateCell = screen.getByTestId("commit-date-cell");
    expect(dateCell).toHaveTextContent(formatDate(oldTs, { locale: "en" }));
    expect(dateCell).toHaveAttribute("title", formatFullDate(oldTs, "en"));

    rerender(<CommitRow {...baseProps} locale="zh-CN" commit={commit({ timestamp: oldTs })} />);
    expect(dateCell).toHaveTextContent(formatDate(oldTs, { locale: "zh-CN" }));
    expect(dateCell).toHaveAttribute("title", formatFullDate(oldTs, "zh-CN"));
  });
});
