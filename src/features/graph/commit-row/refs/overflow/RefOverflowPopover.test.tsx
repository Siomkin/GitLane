import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommitNode } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { actionMenuOf, useUi } from "@/store/ui";
import { CommitRow } from "@/features/graph/commit-row/CommitRow";

const makeTags = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    name: `v1.${i}.0`,
    kind: "tag" as const,
    targetOid: `tag-oid-${i}`,
  }));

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

const closeGestureBoundary = () => {
  fireEvent.pointerDown(document.body, { clientX: 0, clientY: 0 });
  fireEvent.pointerUp(document.body, { clientX: 0, clientY: 0 });
};

const withElementFromPoint = async (
  target: () => Element | null,
  run: () => Promise<void> | void,
) => {
  const orig = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    writable: true,
    value: () => target(),
  });
  try {
    await run();
  } finally {
    if (orig) Object.defineProperty(document, "elementFromPoint", orig);
    else delete (document as unknown as Record<string, unknown>).elementFromPoint;
    closeGestureBoundary();
  }
};

beforeEach(() => {
  useRepo.setState({
    summary: {
      path: "/work/repo",
      workdir: "/work/repo",
      headBranch: "main",
      headOid: null,
      detached: false,
      unborn: false,
      isWorktree: false,
    },
    worktrees: [],
    dirtyWorktrees: [],
    branches: [],
    selectedCommits: [],
  });
  useUi.setState({ menu: null, draggingFrom: null });
});

describe("RefOverflowPopover drag-and-drop", () => {
  it("keeps the popover interactive for dragging between two hidden branches inside the same popover (P1)", async () => {
    render(
      <div className="gp-root">
        <CommitRow
          {...baseProps}
          commit={commit({
            refs: [
              { name: "main", kind: "branch" },
              { name: "release", kind: "branch" },
              { name: "hidden-a", kind: "branch" },
              { name: "hidden-b", kind: "branch" },
              ...makeTags(2),
            ],
          })}
        />
      </div>,
    );

    fireEvent.click(screen.getByTestId("ref-overflow-trigger"));
    const dialog = await screen.findByRole("dialog", { name: "All Refs" });
    const pillA = within(dialog).getByText("hidden-a").closest("[data-branch-drop-target]")!;
    const pillB = within(dialog).getByText("hidden-b").closest("[data-branch-drop-target]")!;

    await withElementFromPoint(() => pillB, async () => {
      fireEvent.pointerDown(pillA, { button: 0, clientX: 5, clientY: 5 });
      fireEvent.pointerMove(window, { clientX: 40, clientY: 40 });

      expect(useUi.getState().draggingFrom).toEqual({ name: "hidden-a", kind: "local" });
      // Pointer has not left the popover: stay visible & interactive so pillB can receive the drop.
      expect(dialog).not.toHaveClass("pointer-events-none");
      expect(dialog).not.toHaveClass("opacity-0");
      expect(dialog.parentElement).not.toHaveClass("pointer-events-none");

      fireEvent.pointerUp(pillB, { clientX: 60, clientY: 70 });
      expect(actionMenuOf(useUi.getState())).toMatchObject({
        from: { name: "hidden-a", kind: "local" },
        to: { kind: "local", name: "hidden-b" },
      });
      expect(useUi.getState().draggingFrom).toBeNull();
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument(),
      );
    });
  });

  it("switches to click-through opacity-0 once a hidden-branch drag leaves the popover and drops onto a commit row (P1)", async () => {
    render(
      <div className="gp-root">
        <CommitRow
          {...baseProps}
          commit={commit({
            id: "c1",
            shortId: "c1",
            summary: "Source commit",
            refs: [
              { name: "main", kind: "branch" },
              { name: "feature", kind: "branch" },
              ...makeTags(4),
            ],
          })}
        />
        <CommitRow
          {...baseProps}
          top={40}
          commit={commit({ id: "c2", shortId: "c2", summary: "Target commit" })}
        />
      </div>,
    );

    fireEvent.click(screen.getByTestId("ref-overflow-trigger"));
    const dialog = await screen.findByRole("dialog", { name: "All Refs" });
    expect(dialog).toHaveClass("z-40");
    const featurePill = within(dialog).getByText("feature").closest("[data-branch-drop-target]")!;
    const targetRow = screen.getByText("Target commit").closest("[data-branch-drop-target]")!;

    await withElementFromPoint(() => targetRow, async () => {
      fireEvent.pointerDown(featurePill, { button: 0, clientX: 5, clientY: 5 });
      fireEvent.pointerMove(window, { clientX: 40, clientY: 40 });
      expect(dialog).not.toHaveClass("pointer-events-none");

      // Pointer exits popover bounds -> become transparent & click-through.
      fireEvent.pointerLeave(dialog);
      expect(dialog).toHaveClass("pointer-events-none", "opacity-0");
      expect(dialog.parentElement).toHaveClass("pointer-events-none");

      fireEvent.pointerUp(targetRow, { clientX: 60, clientY: 70 });
      expect(actionMenuOf(useUi.getState())).toMatchObject({
        from: { name: "feature", kind: "local" },
        to: { kind: "commit", sha: "c2", shortSha: "c2" },
      });
      expect(useUi.getState().draggingFrom).toBeNull();
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument(),
      );
    });
  });

  it("switches immediately to pass-through when fast pointer movement exits the popover before drag activation", async () => {
    render(
      <div className="gp-root">
        <CommitRow
          {...baseProps}
          commit={commit({
            id: "c1",
            shortId: "c1",
            summary: "Source commit",
            refs: [
              { name: "main", kind: "branch" },
              { name: "feature", kind: "branch" },
              ...makeTags(4),
            ],
          })}
        />
      </div>,
    );

    fireEvent.click(screen.getByTestId("ref-overflow-trigger"));
    const dialog = await screen.findByRole("dialog", { name: "All Refs" });
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
      left: 100,
      top: 100,
      right: 400,
      bottom: 300,
      width: 300,
      height: 200,
      x: 100,
      y: 100,
      toJSON: () => {},
    });
    const featurePill = within(dialog).getByText("feature").closest("[data-branch-drop-target]")!;

    // Press inside popover, exit before threshold, then cross threshold outside bounds.
    fireEvent.pointerDown(featurePill, { button: 0, clientX: 150, clientY: 150 });
    fireEvent.pointerLeave(dialog);
    expect(dialog).not.toHaveClass("pointer-events-none");

    fireEvent.pointerMove(window, { clientX: 150, clientY: 350 });
    expect(dialog).toHaveClass("pointer-events-none", "opacity-0");
    expect(dialog.parentElement).toHaveClass("pointer-events-none");

    fireEvent.pointerUp(document.body, { clientX: 150, clientY: 350 });
    closeGestureBoundary();
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument(),
    );
  });

  it("does not leak drag-origin state when pressing a popover pill and hitting Escape before drag threshold (P2)", async () => {
    render(
      <div className="gp-root">
        <CommitRow
          {...baseProps}
          commit={commit({
            id: "c1",
            shortId: "c1",
            summary: "Source",
            refs: [{ name: "external", kind: "branch" }],
          })}
        />
        <CommitRow
          {...baseProps}
          top={40}
          commit={commit({
            id: "c2",
            shortId: "c2",
            summary: "Popover commit",
            refs: [
              { name: "main", kind: "branch" },
              { name: "hidden-branch", kind: "branch" },
              ...makeTags(4),
            ],
          })}
        />
      </div>,
    );

    const trigger = screen.getByTestId("ref-overflow-trigger");
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "All Refs" });
    const hiddenPill = within(dialog).getByText("hidden-branch").closest("[data-branch-drop-target]")!;

    // Press below drag threshold and abort with Escape (no pointerup).
    fireEvent.pointerDown(hiddenPill, { button: 0, clientX: 5, clientY: 5 });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(useUi.getState().draggingFrom).toBeNull();

    // Ensure popover is open, then start an unrelated external drag.
    if (!screen.queryByRole("dialog", { name: "All Refs" })) {
      fireEvent.click(trigger);
    }
    const activeDialog = await screen.findByRole("dialog", { name: "All Refs" });
    const externalPill = screen.getByText("external").closest("[data-branch-drop-target]")!;
    fireEvent.pointerDown(externalPill, { button: 0, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(window, { clientX: 40, clientY: 40 });
    fireEvent.pointerLeave(activeDialog);

    expect(useUi.getState().draggingFrom).toEqual({ name: "external", kind: "local" });
    expect(activeDialog).not.toHaveClass("pointer-events-none");
    expect(activeDialog).not.toHaveClass("opacity-0");

    fireEvent.pointerUp(document.body, { clientX: 40, clientY: 40 });
    closeGestureBoundary();
  });

  it("spring-loads +N on external branch drag hover, allows dropping onto a hidden branch, and closes popover", async () => {
    vi.useFakeTimers();
    let dropTarget: Element | null = null;
    try {
      render(
        <div className="gp-root">
          <CommitRow
            {...baseProps}
            commit={commit({
              id: "c1",
              shortId: "c1",
              summary: "Source",
              refs: [{ name: "topic", kind: "branch" }],
            })}
          />
          <CommitRow
            {...baseProps}
            top={40}
            commit={commit({
              id: "c2",
              shortId: "c2",
              summary: "Target",
              refs: [
                { name: "main", kind: "branch" },
                { name: "release", kind: "branch" },
                { name: "hidden-branch", kind: "branch" },
                ...makeTags(2),
              ],
            })}
          />
        </div>,
      );

      await withElementFromPoint(() => dropTarget, () => {
        const topicPill = screen.getByText("topic");
        fireEvent.pointerDown(topicPill, { button: 0, clientX: 5, clientY: 5 });
        fireEvent.pointerMove(window, { clientX: 40, clientY: 40 });
        expect(useUi.getState().draggingFrom).toEqual({ name: "topic", kind: "local" });

        fireEvent.pointerEnter(screen.getByTestId("ref-overflow-trigger"));
        act(() => {
          vi.advanceTimersByTime(250);
        });

        const dialog = screen.getByRole("dialog", { name: "All Refs" });
        expect(dialog).not.toHaveClass("pointer-events-none");
        expect(dialog.parentElement).not.toHaveClass("pointer-events-none");
        const hiddenPill = within(dialog).getByText("hidden-branch").closest("[data-branch-drop-target]")!;
        dropTarget = hiddenPill;

        fireEvent.pointerUp(hiddenPill, { clientX: 60, clientY: 70 });
        expect(actionMenuOf(useUi.getState())).toMatchObject({
          from: { name: "topic", kind: "local" },
          to: { kind: "local", name: "hidden-branch" },
        });
        expect(useUi.getState().draggingFrom).toBeNull();
      });
      await act(async () => {
        await vi.runAllTimersAsync();
      });
      expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("spring-loads +N when dragging a visible branch on the same row and drops onto a hidden sibling branch", async () => {
    vi.useFakeTimers();
    let dropTarget: Element | null = null;
    try {
      render(
        <div className="gp-root">
          <CommitRow
            {...baseProps}
            commit={commit({
              refs: [
                { name: "main", kind: "branch" },
                { name: "release", kind: "branch" },
                { name: "hidden-sibling", kind: "branch" },
                ...makeTags(2),
              ],
            })}
          />
        </div>,
      );

      await withElementFromPoint(() => dropTarget, () => {
        const visibleMain = within(screen.getByTestId("ref-cluster-pills")).getByText("main");
        fireEvent.pointerDown(visibleMain, { button: 0, clientX: 5, clientY: 5 });
        fireEvent.pointerMove(window, { clientX: 40, clientY: 40 });
        expect(useUi.getState().draggingFrom).toEqual({ name: "main", kind: "local" });

        fireEvent.pointerEnter(screen.getByTestId("ref-overflow-trigger"));
        act(() => {
          vi.advanceTimersByTime(250);
        });

        const dialog = screen.getByRole("dialog", { name: "All Refs" });
        expect(dialog).not.toHaveClass("pointer-events-none");
        const hiddenSibling = within(dialog)
          .getByText("hidden-sibling")
          .closest("[data-branch-drop-target]")!;
        dropTarget = hiddenSibling;

        fireEvent.pointerUp(hiddenSibling, { clientX: 60, clientY: 70 });
        expect(actionMenuOf(useUi.getState())).toMatchObject({
          from: { name: "main", kind: "local" },
          to: { kind: "local", name: "hidden-sibling" },
        });
        expect(useUi.getState().draggingFrom).toBeNull();
      });
      await act(async () => {
        await vi.runAllTimersAsync();
      });
      expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects dropping a same-row dragged branch onto itself inside the spring-loaded popover", async () => {
    vi.useFakeTimers();
    let dropTarget: Element | null = null;
    try {
      render(
        <div className="gp-root">
          <CommitRow
            {...baseProps}
            commit={commit({
              refs: [
                { name: "main", kind: "branch" },
                { name: "release", kind: "branch" },
                { name: "hidden-sibling", kind: "branch" },
                ...makeTags(2),
              ],
            })}
          />
        </div>,
      );

      await withElementFromPoint(() => dropTarget, () => {
        const visibleMain = within(screen.getByTestId("ref-cluster-pills")).getByText("main");
        fireEvent.pointerDown(visibleMain, { button: 0, clientX: 5, clientY: 5 });
        fireEvent.pointerMove(window, { clientX: 40, clientY: 40 });
        expect(useUi.getState().draggingFrom).toEqual({ name: "main", kind: "local" });

        fireEvent.pointerEnter(screen.getByTestId("ref-overflow-trigger"));
        act(() => {
          vi.advanceTimersByTime(250);
        });

        const dialog = screen.getByRole("dialog", { name: "All Refs" });
        const selfPill = within(dialog).getByText("main").closest("[data-branch-drop-target]")!;
        dropTarget = selfPill;

        fireEvent.pointerUp(selfPill, { clientX: 60, clientY: 70 });
        expect(actionMenuOf(useUi.getState())).toBeNull();
        expect(useUi.getState().draggingFrom).toBeNull();
      });
      await act(async () => {
        await vi.runAllTimersAsync();
      });
      expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps an already-open popover open while dragging an inline CombinedRefPill and closes it on drag end", async () => {
    render(
      <div className="gp-root">
        <CommitRow
          {...baseProps}
          commit={commit({
            refs: [
              { name: "release", kind: "branch" },
              { name: "origin/release", kind: "remote" },
              { name: "other", kind: "branch" },
              { name: "hidden-sibling", kind: "branch" },
              ...makeTags(2),
            ],
          })}
        />
      </div>,
    );

    fireEvent.click(screen.getByTestId("ref-overflow-trigger"));
    const dialog = await screen.findByRole("dialog", { name: "All Refs" });
    const inlineCombined = within(screen.getByTestId("ref-cluster-pills")).getByTitle(
      "release — local + 1 remote in sync (click to split)",
    );
    const hiddenSibling = within(dialog)
      .getByText("hidden-sibling")
      .closest("[data-branch-drop-target]")!;

    await withElementFromPoint(() => hiddenSibling, async () => {
      fireEvent.pointerDown(inlineCombined, { button: 0, clientX: 5, clientY: 5 });
      fireEvent.pointerMove(window, { clientX: 40, clientY: 40 });

      expect(useUi.getState().draggingFrom).toEqual({ name: "release", kind: "local" });
      expect(screen.getByRole("dialog", { name: "All Refs" })).toBeInTheDocument();
      expect(dialog).not.toHaveClass("pointer-events-none");

      fireEvent.pointerUp(hiddenSibling, { clientX: 60, clientY: 70 });
      expect(actionMenuOf(useUi.getState())).toMatchObject({
        from: { name: "release", kind: "local" },
        to: { kind: "local", name: "hidden-sibling" },
      });
      expect(useUi.getState().draggingFrom).toBeNull();
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "All Refs" })).not.toBeInTheDocument(),
      );
    });
  });
});
