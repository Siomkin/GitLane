// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MergeStepKind, MergeStepStatus } from "@/lib/api";
import { MergeHistoryControls } from "./MergeHistoryControls";
import { deriveMergeHistoryView } from "./model";
import type { MergeHistoryActions } from "./useMergeHistoryActions";

function makeActions(stepCount = 1, canBack = true, canForward = false): MergeHistoryActions {
  const steps = Array.from({ length: stepCount }, (_, i) => ({
    beforeOid: `b${String(i).padStart(39, "0")}`,
    afterOid: `a${String(i).padStart(39, "0")}`,
    beforeShort: `b00000${i}`.slice(0, 7),
    afterShort: `a00000${i}`.slice(0, 7),
    source: `feat-${i}`,
    kind: i % 2 === 0 ? MergeStepKind.MergeCommit : MergeStepKind.FastForward,
    status: i === 0 && canForward ? MergeStepStatus.Undone : MergeStepStatus.Active,
    timestamp: 1700000000 - i * 600,
    beforeAvailable: true,
    afterAvailable: true,
  }));

  const view = deriveMergeHistoryView({
    summary: {
      path: "/repo",
      name: "repo",
      headBranch: "main",
      headOid: steps[0]?.afterOid ?? "a".repeat(40),
      detached: false,
      unborn: false,
      isWorktree: false,
      mainPath: null,
      workdir: "/repo",
    } as never,
    mergeHistory: {
      branch: "main",
      headOid: steps[0]?.afterOid ?? "a".repeat(40),
      steps,
      backIndex: canBack ? 0 : null,
      forwardIndex: canForward ? 0 : null,
      forwardBlockedByGc: false,
      backRequiresConfirm: false,
      truncated: stepCount > 20,
    },
    mergeHistoryError: null,
    hasOperation: false,
    workCount: 0,
    loading: false,
  });

  return {
    view,
    busy: false,
    runMergeBack: vi.fn(),
    runMergeForward: vi.fn(),
    jumpToStep: vi.fn(),
  };
}

describe("MergeHistoryControls", () => {
  it("shows availability dot on Recover and opens popover with Back/Forward, rows, and Reflog footer", () => {
    const actions = makeActions(2, true, false);
    const onOpenRecovery = vi.fn();
    const onOpen = vi.fn();

    const { container } = render(
      <MergeHistoryControls
        actions={actions}
        disabled={false}
        onOpenRecovery={onOpenRecovery}
        onOpen={onOpen}
      />,
    );

    expect(container.querySelector("[data-merge-history-dot]")).not.toBeNull();
    const trigger = screen.getByRole("button");
    fireEvent.click(trigger);

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Local merge history")).toBeTruthy();

    const backBtn = screen.getByRole("button", { name: /Undo merge/i });
    const fwdBtn = screen.getByRole("button", { name: /Redo merge/i });
    expect((backBtn as HTMLButtonElement).disabled).toBe(false);
    expect((fwdBtn as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(backBtn);
    expect(actions.runMergeBack).toHaveBeenCalledTimes(1);

    fireEvent.click(trigger);
    const reflogBtn = screen.getByRole("button", { name: /Open full Reflog recovery/i });
    fireEvent.click(reflogBtn);
    expect(onOpenRecovery).toHaveBeenCalledTimes(1);
  });

  it("pins Back/Forward bar and Reflog footer outside the scrollable list for long histories", () => {
    const actions = makeActions(25, true, false);
    render(
      <MergeHistoryControls
        actions={actions}
        disabled={false}
        onOpenRecovery={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button"));
    const popover = document.querySelector("[data-merge-history-popover]") as HTMLElement;
    expect(popover.className).toContain("flex-col");
    expect(popover.className).toContain("max-h-");

    const scroller = popover.querySelector(".overflow-y-auto") as HTMLElement;
    expect(scroller).not.toBeNull();

    const backBtn = screen.getByRole("button", { name: /Undo merge/i });
    const reflogBtn = screen.getByRole("button", { name: /Open full Reflog recovery/i });
    expect(scroller.contains(backBtn)).toBe(false);
    expect(scroller.contains(reflogBtn)).toBe(false);
    expect(screen.getByText(/Showing the most recent merges/i)).toBeTruthy();
  });

  it("hides the dot when no step is actionable and still opens full Reflog recovery", () => {
    const actions = makeActions(0, false, false);
    const onOpenRecovery = vi.fn();

    const { container } = render(
      <MergeHistoryControls
        actions={actions}
        disabled={false}
        onOpenRecovery={onOpenRecovery}
      />,
    );

    expect(container.querySelector("[data-merge-history-dot]")).toBeNull();
    fireEvent.click(screen.getByRole("button"));
    fireEvent.click(screen.getByRole("button", { name: /Open full Reflog recovery/i }));
    expect(onOpenRecovery).toHaveBeenCalledTimes(1);
  });
});
