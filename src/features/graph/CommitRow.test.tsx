import { Profiler } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitNode } from "@/lib/api";
import { beginBranchPointerDrag } from "@/hooks/branchPointerDrag";
import { useRepo } from "@/store/repo";
import { useUi, actionMenuOf, commitMenuOf, contextMenuOf, tagMenuOf, worktreeMenuOf } from "@/store/ui";
import { CommitRow } from "./commit-row";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  computeColumnLayout,
} from "./columns";
import { formatDate, formatFullDate } from "./historyRowShared";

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

beforeEach(() => {
  useRepo.setState({
    summary: { path: "/work/repo", workdir: "/work/repo", headBranch: "main", headOid: null, detached: false, unborn: false, isWorktree: false },
    worktrees: [],
    dirtyWorktrees: [],
    branches: [],
    selectedCommits: [],
    checkoutBranch: realCheckoutBranch,
    checkoutRemoteBranch: realCheckoutRemoteBranch,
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
    fireEvent.doubleClick(screen.getByText("origin/feature"));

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
    fireEvent.doubleClick(screen.getByText("origin/feature"));

    await waitFor(() => expect(checkoutRemoteBranch).toHaveBeenCalledWith("origin", "feature"));
    expect(checkoutBranch).not.toHaveBeenCalled();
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
    expect(screen.queryByText("origin/main")).not.toBeInTheDocument();

    fireEvent.click(combined);

    // Split: the individual pills plus the recombine chevron.
    expect(screen.getByText("origin/main")).toBeInTheDocument();
    expect(screen.getByText("main")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Combine local + remote"));
    expect(screen.queryByText("origin/main")).not.toBeInTheDocument();
  });

  it("keeps keyboard focus in a dimmed branch cell when splitting and recombining", () => {
    const columnLayout = computeColumnLayout(
      { ...DEFAULT_GRAPH_COLUMNS, branchTag: true },
      DEFAULT_GRAPH_COLUMN_WIDTHS,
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
    render(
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

    const row = screen.getByRole("button");
    expect(row.className).not.toContain("[contain:layout_style_paint]");
    const branchCell = screen.getByTestId("commit-branch-cell");
    expect(branchCell.className).toContain("hover:z-30");
    expect(branchCell.className).toContain("focus-within:z-30");
    expect(branchCell.className).toContain("[mask-image:");
    const inner = branchCell.firstElementChild;
    expect(inner?.className).toContain("has-[>*]:group-hover/branch:overflow-visible");
    expect(inner?.className).toContain("has-[>*]:group-focus-within/branch:overflow-visible");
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

describe("CommitRow ref overflow and popover", () => {
  const makeTags = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ name: `v1.${i}.0`, kind: "tag" as const, targetOid: `tag-oid-${i}` }));
  const wtEntry = (name: string, branch: string | null = null) => ({
    name,
    path: `/work/${name}`,
    branch,
    head: "c1",
    isMain: false,
    bare: false,
    prunable: false,
    locked: false,
  });
  const branchLayout = (branchTag = DEFAULT_GRAPH_COLUMN_WIDTHS.branchTag) =>
    computeColumnLayout({ ...DEFAULT_GRAPH_COLUMNS, branchTag: true }, { ...DEFAULT_GRAPH_COLUMN_WIDTHS, branchTag }, 90);
  const detachedSummary = (detached: boolean) => ({
    path: "/work/repo",
    workdir: "/work/repo",
    headBranch: detached ? null : "main",
    headOid: detached ? "c1" : null,
    detached,
    unborn: false,
    isWorktree: false,
  });

  it("renders small ref counts within the visible cap without an overflow trigger", () => {
    render(
      <CommitRow
        {...baseProps}
        commit={commit({
          refs: [
            { name: "main", kind: "branch" },
            { name: "develop", kind: "branch" },
            { name: "v1.0.0", kind: "tag" },
          ],
        })}
      />,
    );
    expect(screen.getByText("main")).toBeInTheDocument();
    expect(screen.getByText("develop")).toBeInTheDocument();
    expect(screen.getByText("v1.0.0")).toBeInTheDocument();
    expect(screen.queryByTestId("ref-overflow-trigger")).not.toBeInTheDocument();
  });

  it("caps 12+ tags, current branch, and detached worktree inline with reserved summary space and shrink-0 +N", () => {
    useRepo.setState({ worktrees: [wtEntry("wt-release")] });
    render(
      <CommitRow
        {...baseProps}
        commit={commit({
          summary: "Release 1.x milestone",
          refs: [{ name: "main", kind: "branch" }, ...makeTags(12)],
        })}
      />,
    );

    const messageCell = screen.getByTestId("commit-message-cell");
    const cluster = within(messageCell).getByTestId("ref-cluster");
    const pills = within(cluster).getByTestId("ref-cluster-pills");
    const trigger = within(cluster).getByTestId("ref-overflow-trigger");
    const summary = within(messageCell).getByText("Release 1.x milestone").closest("span")!;

    expect(messageCell).toHaveClass("overflow-hidden");
    expect(cluster).toHaveClass("max-w-[60%]", "shrink", "min-w-0");
    expect(pills).toHaveClass("min-w-0", "flex-1", "overflow-hidden", "-m-1", "p-1");
    expect(pills.className).toContain("[&>span]:min-w-0");
    expect(pills.className).toContain("[&>span]:shrink");
    expect(within(pills).getByText("main").closest("span[title]")).toHaveClass("overflow-hidden");
    expect(within(pills).getByText("v1.0.0")).toBeInTheDocument();
    expect(within(pills).queryByText("v1.1.0")).not.toBeInTheDocument();
    expect(within(pills).queryByText("wt-release")).not.toBeInTheDocument();
    expect(pills.contains(trigger)).toBe(false);
    expect(trigger).toHaveTextContent("+12");
    expect(trigger).toHaveAttribute("aria-label", "Show 12 more refs");
    expect(trigger).toHaveClass("shrink-0");
    expect(summary).toHaveClass("min-w-0", "flex-1", "truncate");
  });

  it("tightens the inline ref cap when inlineMaxVisible is 2 and keeps 3 when 3", () => {
    const refs = [{ name: "main", kind: "branch" as const }, ...makeTags(4)];
    const { rerender } = render(<CommitRow {...baseProps} inlineMaxVisible={2} commit={commit({ refs })} />);
    const pills = screen.getByTestId("ref-cluster-pills");
    expect(within(pills).getByText("main")).toBeInTheDocument();
    expect(within(pills).queryByText("v1.0.0")).not.toBeInTheDocument();
    expect(screen.getByTestId("ref-overflow-trigger")).toHaveTextContent("+4");

    rerender(<CommitRow {...baseProps} inlineMaxVisible={3} commit={commit({ refs })} />);
    expect(within(pills).getByText("main")).toBeInTheDocument();
    expect(within(pills).getByText("v1.0.0")).toBeInTheDocument();
    expect(screen.getByTestId("ref-overflow-trigger")).toHaveTextContent("+3");
  });

  it("keeps the dedicated Branch / Tag column bounded, exposes tooltips, and applies width-aware caps", () => {
    useRepo.setState({ worktrees: [wtEntry("wt-release")] });
    const { rerender } = render(
      <CommitRow
        {...baseProps}
        columnLayout={branchLayout()}
        commit={commit({ summary: "Dedicated column commit", refs: [{ name: "main", kind: "branch" }, ...makeTags(12)] })}
      />,
    );

    const branchCell = screen.getByTestId("commit-branch-cell");
    expect(branchCell).toHaveClass("overflow-hidden");
    expect(branchCell.className).not.toMatch(/w-max|overflow-visible|group-hover\/branch|group-focus-within\/branch/);
    expect(within(branchCell).getByTitle("main")).toBeInTheDocument();
    expect(within(branchCell).getByTestId("ref-overflow-trigger")).toHaveTextContent("+13");
    expect(within(screen.getByTestId("commit-message-cell")).queryByTestId("ref-overflow-trigger")).not.toBeInTheDocument();

    // Single long tag pill exposes its full ref name via tooltip without expanding.
    act(() => useRepo.setState({ worktrees: [] }));
    rerender(
      <CommitRow
        {...baseProps}
        columnLayout={branchLayout(100)}
        commit={commit({ refs: [{ name: "v2026.12.14-very-long-release-tag", kind: "tag" }] })}
      />,
    );
    expect(within(screen.getByTestId("commit-branch-cell")).getByTitle("v2026.12.14-very-long-release-tag")).toBeInTheDocument();

    // Narrow (<130px) caps at 1 slot; wide (>=220px) allows 3 badges without +N.
    rerender(
      <CommitRow
        {...baseProps}
        columnLayout={branchLayout(100)}
        commit={commit({ refs: [{ name: "main", kind: "branch" }, { name: "v1.0.0", kind: "tag" }] })}
      />,
    );
    const narrowTrigger = within(screen.getByTestId("commit-branch-cell")).getByTestId("ref-overflow-trigger");
    expect(narrowTrigger).toHaveTextContent("+1");
    expect(narrowTrigger).toHaveAttribute("aria-label", "Show 1 more ref");

    rerender(
      <CommitRow
        {...baseProps}
        columnLayout={branchLayout(240)}
        commit={commit({ refs: [{ name: "main", kind: "branch" }, ...makeTags(2)] })}
      />,
    );
    expect(screen.queryByTestId("ref-overflow-trigger")).not.toBeInTheDocument();
  });

  it("keeps detached HEAD shrinkable and +N shrink-0 inside a minimum 88px Branch / Tag column", () => {
    useRepo.setState({ summary: detachedSummary(true) });
    render(<CommitRow {...baseProps} currentBranch={null} columnLayout={branchLayout(88)} commit={commit({ refs: makeTags(12) })} />);

    const cluster = within(screen.getByTestId("commit-branch-cell")).getByTestId("ref-cluster");
    const pills = within(cluster).getByTestId("ref-cluster-pills");
    const trigger = within(cluster).getByTestId("ref-overflow-trigger");
    expect(cluster).toHaveClass("w-full", "min-w-0");
    expect(pills).toHaveClass("-m-1", "p-1");
    const detachedLabel = within(pills).getByText("detached HEAD");
    expect(detachedLabel).toHaveClass("min-w-0", "truncate");
    expect(detachedLabel.parentElement).toHaveClass("overflow-hidden");
    expect(pills.contains(trigger)).toBe(false);
    expect(trigger).toHaveClass("shrink-0");
    expect(trigger).toHaveTextContent("+12");
  });

  it("opens a portaled grouped popover on +N click without selecting the row, and omits empty sections", async () => {
    const onSelect = vi.fn();
    useRepo.setState({ summary: detachedSummary(true), worktrees: [wtEntry("wt-extra")] });

    const { rerender } = render(
      <div className="gp-root">
        <CommitRow
          {...baseProps}
          currentBranch={null}
          onSelect={onSelect}
          commit={commit({
            refs: [{ name: "main", kind: "branch" }, { name: "origin/main", kind: "remote" }, ...makeTags(4)],
          })}
        />
      </div>,
    );

    const trigger = screen.getByTestId("ref-overflow-trigger");
    fireEvent.click(trigger);
    expect(onSelect).not.toHaveBeenCalled();

    const dialog = screen.getByRole("dialog", { name: "All Refs" });
    expect(dialog.closest(".gp-root")).not.toBeNull();
    expect(within(dialog).getByRole("heading", { name: "Branches" })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Tags" })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Worktrees" })).toBeInTheDocument();
    expect(within(dialog).getByText("detached HEAD")).toBeInTheDocument();
    expect(within(dialog).getByTitle("main — local + 1 remote in sync (click to split)")).toBeInTheDocument();
    expect(within(dialog).getByText("v1.3.0")).toBeInTheDocument();
    const wtPill = within(dialog).getByText("wt-extra");
    expect(wtPill).toBeInTheDocument();
    expect(wtPill.parentElement).toHaveClass("overflow-hidden");

    fireEvent.click(dialog);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument());

    // Tag-only commit omits empty Branches and Worktrees sections.
    act(() => useRepo.setState({ summary: detachedSummary(false), worktrees: [] }));
    rerender(
      <div className="gp-root">
        <CommitRow {...baseProps} onSelect={onSelect} commit={commit({ refs: makeTags(5) })} />
      </div>,
    );
    fireEvent.click(screen.getByTestId("ref-overflow-trigger"));
    const tagOnly = screen.getByRole("dialog", { name: "All Refs" });
    expect(within(tagOnly).queryByRole("heading", { name: "Branches" })).not.toBeInTheDocument();
    expect(within(tagOnly).getByRole("heading", { name: "Tags" })).toBeInTheDocument();
    expect(within(tagOnly).queryByRole("heading", { name: "Worktrees" })).not.toBeInTheDocument();
  });

  it("preserves checkout, split, and context menu interactions inside the overflow popover", async () => {
    const checkoutBranch = vi.fn().mockResolvedValue("Checked out feature");
    const onSelect = vi.fn();
    useRepo.setState({ checkoutBranch });

    render(
      <CommitRow
        {...baseProps}
        onSelect={onSelect}
        commit={commit({
          refs: [
            { name: "main", kind: "branch" },
            { name: "origin/main", kind: "remote" },
            { name: "feature", kind: "branch" },
            ...makeTags(4),
          ],
        })}
      />,
    );

    fireEvent.click(screen.getByTestId("ref-overflow-trigger"));
    const dialog = screen.getByRole("dialog", { name: "All Refs" });

    fireEvent.click(within(dialog).getByTitle("main — local + 1 remote in sync (click to split)"));
    expect(within(dialog).getByText("origin/main")).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.doubleClick(within(dialog).getByText("feature"));
    await waitFor(() => expect(checkoutBranch).toHaveBeenCalledWith("feature"));

    fireEvent.contextMenu(within(dialog).getByText("v1.3.0"));
    expect(tagMenuOf(useUi.getState())).toMatchObject({ name: "v1.3.0", sha: "c1", refOid: "tag-oid-3" });
    expect(commitMenuOf(useUi.getState())).toBeNull();

    // Active context menu cancels outside-press and Escape dismissal.
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "All Refs" })).toBeInTheDocument();
  });

  it("scrolls long ref lists within a bounded height and dismisses on Escape or outside click", async () => {
    render(<CommitRow {...baseProps} commit={commit({ refs: makeTags(25) })} />);
    const trigger = screen.getByTestId("ref-overflow-trigger");
    expect(trigger).toHaveTextContent("+23");
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "All Refs" });
    const body = within(dialog).getByTestId("ref-overflow-popover-body");
    expect(body).toHaveClass("max-h-[260px]", "overflow-y-auto");
    expect(within(body).getByText("v1.0.0")).toBeInTheDocument();
    expect(within(body).getByText("v1.24.0")).toBeInTheDocument();

    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);
    await screen.findByRole("dialog", { name: "All Refs" });
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    fireEvent.pointerUp(document.body);
    fireEvent.mouseUp(document.body);
    fireEvent.click(document.body);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument());
  });

  it.each([
    { label: "with extra tags", extraTags: 3, initialTrigger: "+2" },
    { label: "without extra tags (overflowCount === 0)", extraTags: 0, initialTrigger: null },
  ])(
    "opens the popover pre-expanded when splitting a 5-remote combined branch $label",
    async ({ extraTags, initialTrigger }) => {
      const fiveRemotes = ["origin", "upstream", "fork1", "fork2", "fork3"].map((r) => ({
        name: `${r}/main`,
        kind: "remote" as const,
      }));
      render(
        <div className="gp-root">
          <CommitRow
            {...baseProps}
            commit={commit({ refs: [{ name: "main", kind: "branch" }, ...fiveRemotes, ...makeTags(extraTags)] })}
          />
        </div>,
      );

      if (initialTrigger) expect(screen.getByTestId("ref-overflow-trigger")).toHaveTextContent(initialTrigger);
      else expect(screen.queryByTestId("ref-overflow-trigger")).not.toBeInTheDocument();

      const pills = screen.getByTestId("ref-cluster-pills");
      fireEvent.click(within(pills).getByTitle("main — local + 5 remotes in sync (click to split)"));
      expect(within(pills).queryByText("origin/main")).not.toBeInTheDocument();

      const dialog = await screen.findByRole("dialog", { name: "All Refs" });
      for (const remote of fiveRemotes) expect(within(dialog).getByText(remote.name)).toBeInTheDocument();
      expect(within(dialog).getByTitle("Combine local + remote")).toBeInTheDocument();
    },
  );

  it("expands a fitting combined branch inline and collapses trailing tags into +N", () => {
    render(
      <CommitRow
        {...baseProps}
        commit={commit({
          refs: [{ name: "main", kind: "branch" }, { name: "origin/main", kind: "remote" }, ...makeTags(3)],
        })}
      />,
    );

    const pills = screen.getByTestId("ref-cluster-pills");
    expect(within(pills).getByText("v1.0.0")).toBeInTheDocument();
    expect(screen.getByTestId("ref-overflow-trigger")).toHaveTextContent("+2");

    fireEvent.click(within(pills).getByTitle("main — local + 1 remote in sync (click to split)"));
    expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument();
    expect(within(pills).getByText("main")).toBeInTheDocument();
    expect(within(pills).getByText("origin/main")).toBeInTheDocument();
    expect(within(pills).queryByText("v1.0.0")).not.toBeInTheDocument();
    expect(screen.getByTestId("ref-overflow-trigger")).toHaveTextContent("+3");
  });

  it("keeps +N mounted and restores focus when opening the popover from an inline-expanded combined branch", async () => {
    render(
      <div className="gp-root">
        <CommitRow
          {...baseProps}
          commit={commit({
            refs: [{ name: "main", kind: "branch" }, { name: "origin/main", kind: "remote" }, ...makeTags(2)],
          })}
        />
      </div>,
    );

    const pills = screen.getByTestId("ref-cluster-pills");
    expect(screen.queryByTestId("ref-overflow-trigger")).not.toBeInTheDocument();

    // Split inline: 2 branch pills + +2 trigger.
    fireEvent.click(within(pills).getByTitle("main — local + 1 remote in sync (click to split)"));
    expect(within(pills).getByText("origin/main")).toBeInTheDocument();
    const trigger = screen.getByTestId("ref-overflow-trigger");
    expect(trigger).toHaveTextContent("+2");

    // Opening +2 keeps both the inline split and the +2 trigger mounted.
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "All Refs" });
    expect(screen.getByTestId("ref-overflow-trigger")).toBe(trigger);
    expect(within(pills).getByText("origin/main")).toBeInTheDocument();

    // Pressing Escape closes the popover, preserves the inline split, and restores focus to +2.
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument());
    expect(within(pills).getByText("origin/main")).toBeInTheDocument();
    expect(screen.getByTestId("ref-overflow-trigger")).toHaveFocus();
  });

  it.each([
    { dirty: false, expectedTitle: "feature/very-long-worktree-branch — checked out in worktree: wt-long" },
    { dirty: true, expectedTitle: "feature/very-long-worktree-branch — checked out in worktree: wt-long — uncommitted changes" },
  ])("preserves full branch and worktree names in truncated worktree tooltips (dirty=$dirty)", ({ dirty, expectedTitle }) => {
    useRepo.setState({
      worktrees: [wtEntry("wt-long", "feature/very-long-worktree-branch")],
      dirtyWorktrees: dirty ? ["/work/wt-long"] : [],
    });
    render(
      <CommitRow
        {...baseProps}
        columnLayout={branchLayout(100)}
        commit={commit({ refs: [{ name: "feature/very-long-worktree-branch", kind: "branch" }] })}
      />,
    );
    expect(within(screen.getByTestId("commit-branch-cell")).getByTitle(expectedTitle)).toBeInTheDocument();
  });

  it("drags a branch pill from inside the +N popover onto another commit row and opens the action menu", async () => {
    render(
      <div className="gp-root">
        <CommitRow
          {...baseProps}
          commit={commit({
            id: "c1",
            shortId: "c1",
            summary: "Source commit",
            refs: [{ name: "main", kind: "branch" }, { name: "feature", kind: "branch" }, ...makeTags(4)],
          })}
        />
        <CommitRow {...baseProps} top={40} commit={commit({ id: "c2", shortId: "c2", summary: "Target commit" })} />
      </div>,
    );

    fireEvent.click(screen.getByTestId("ref-overflow-trigger"));
    const dialog = await screen.findByRole("dialog", { name: "All Refs" });
    const featurePill = within(dialog).getByText("feature");
    const targetRow = screen.getByText("Target commit").closest("[data-branch-drop-target]")!;

    const origElementFromPoint = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, writable: true, value: () => targetRow });
    try {
      fireEvent.pointerDown(featurePill, { button: 0, clientX: 5, clientY: 5 });
      fireEvent.pointerMove(window, { clientX: 40, clientY: 40 });
      expect(useUi.getState().draggingFrom).toEqual({ name: "feature", kind: "local" });
      fireEvent.pointerUp(targetRow, { clientX: 60, clientY: 70 });

      expect(actionMenuOf(useUi.getState())).toMatchObject({
        from: { name: "feature", kind: "local" },
        to: { kind: "commit", sha: "c2", shortSha: "c2" },
      });
      expect(useUi.getState().draggingFrom).toBeNull();
    } finally {
      if (origElementFromPoint) Object.defineProperty(document, "elementFromPoint", origElementFromPoint);
      else delete (document as unknown as Record<string, unknown>).elementFromPoint;
      closeGestureBoundary();
    }
  });
});
