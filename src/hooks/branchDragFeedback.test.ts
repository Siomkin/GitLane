import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { BranchKind } from "@/lib/api";
import {
  DRAG_SOURCE_ATTR,
  DROP_TARGET_ACTIVE_ATTR,
  type BranchDropTargetMatch,
} from "@/lib/branchDragTargets";
import { BRANCH_DRAG_GHOST_CLASS, createBranchDragFeedback } from "./branchDragFeedback";

const originalInnerWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
const originalInnerHeight = Object.getOwnPropertyDescriptor(window, "innerHeight");

function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
}

function mockRect(el: Element, width: number, height: number) {
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  });
}

beforeEach(() => {
  document.body.innerHTML = "";
  setViewport(1024, 768);
});

afterEach(() => {
  if (originalInnerWidth) Object.defineProperty(window, "innerWidth", originalInnerWidth);
  if (originalInnerHeight) Object.defineProperty(window, "innerHeight", originalInnerHeight);
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("branchDragFeedback", () => {
  it("mounts the ghost inside .gp-root when present and marks the source only on mount", () => {
    const gpRoot = document.createElement("div");
    gpRoot.className = "gp-root";
    document.body.appendChild(gpRoot);
    const sourceEl = document.createElement("span");
    gpRoot.appendChild(sourceEl);

    const feedback = createBranchDragFeedback({ name: "feature/token-refresh", kind: BranchKind.Local }, sourceEl);
    expect(sourceEl.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);
    expect(document.querySelector(`.${BRANCH_DRAG_GHOST_CLASS}`)).toBeNull();

    feedback.mount(100, 120);
    expect(sourceEl.getAttribute(DRAG_SOURCE_ATTR)).toBe("true");

    const ghost = gpRoot.querySelector(`.${BRANCH_DRAG_GHOST_CLASS}`) as HTMLDivElement | null;
    expect(ghost).not.toBeNull();
    expect(ghost?.parentElement).toBe(gpRoot);
    expect(ghost?.getAttribute("aria-hidden")).toBe("true");
    expect(ghost?.textContent).toBe("feature/token-refresh");
    // CSP: only inline transform is written on the ghost.
    expect(ghost?.style.cssText.trim()).toBe("transform: translate3d(114px, 134px, 0);");

    feedback.destroy();
  });

  it("falls back to document.body when .gp-root is absent", () => {
    const feedback = createBranchDragFeedback({ name: "main", kind: BranchKind.Local }, null);
    feedback.mount(50, 60);

    const ghost = document.body.querySelector(`.${BRANCH_DRAG_GHOST_CLASS}`);
    expect(ghost?.parentElement).toBe(document.body);
    feedback.destroy();
  });

  it("toggles single-host active attribute and updates ghost labels across commit, ref, and empty targets", () => {
    const commitA = document.createElement("div");
    const commitB = document.createElement("div");
    const refPill = document.createElement("span");
    document.body.append(commitA, commitB, refPill);

    const feedback = createBranchDragFeedback({ name: "feature/token-refresh", kind: BranchKind.Local }, null);
    feedback.mount(100, 100);
    const ghost = document.querySelector(`.${BRANCH_DRAG_GHOST_CLASS}`)!;

    const matchA: BranchDropTargetMatch = {
      host: commitA,
      target: { kind: "commit", sha: "a4e2c19000", shortSha: "a4e2c19" },
    };
    feedback.update(120, 140, matchA);
    expect(commitA.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(commitB.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(ghost.textContent).toBe("feature/token-refresh → a4e2c19");
    expect(ghost.querySelector(".branch-drag-ghost-target")?.getAttribute("data-target-kind")).toBe("commit");

    const matchB: BranchDropTargetMatch = {
      host: commitB,
      target: { kind: "commit", sha: "c3f91a2000", shortSha: "c3f91a2" },
    };
    feedback.update(120, 170, matchB);
    expect(commitA.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(commitB.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(ghost.textContent).toBe("feature/token-refresh → c3f91a2");

    const matchRef: BranchDropTargetMatch = {
      host: refPill,
      target: { kind: "ref", refKind: BranchKind.Local, name: "fix/race-cleanup" },
    };
    feedback.update(140, 170, matchRef);
    expect(commitB.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(refPill.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(ghost.textContent).toBe("feature/token-refresh → fix/race-cleanup");
    expect(ghost.querySelector(".branch-drag-ghost-target")?.getAttribute("data-target-kind")).toBe("ref");

    // Leaving any target clears both the active attribute and the target chip.
    feedback.update(200, 200, null);
    expect(refPill.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(ghost.textContent).toBe("feature/token-refresh");
    expect(ghost.querySelector(".branch-drag-ghost-target")).toBeNull();

    feedback.destroy();
  });

  it("clamps ghost position inside viewport bounds including narrow viewports with long branch names", () => {
    setViewport(320, 200);
    const longSource = "feature/very-long-branch-name-that-would-otherwise-overflow-a-narrow-window";
    const longTarget = "release/another-extremely-long-target-branch-name-for-clamping-test";
    const targetHost = document.createElement("div");
    document.body.appendChild(targetHost);

    const feedback = createBranchDragFeedback({ name: longSource, kind: BranchKind.Local }, null);
    feedback.mount(310, 190);
    const ghost = document.querySelector(`.${BRANCH_DRAG_GHOST_CLASS}`) as HTMLDivElement;
    mockRect(ghost, 296, 30);

    feedback.update(310, 190, {
      host: targetHost,
      target: { kind: "ref", refKind: BranchKind.Local, name: longTarget },
    });
    // maxLeft = 320 - 296 - 12 = 12, maxTop = 200 - 30 - 12 = 158
    expect(ghost.style.transform).toBe("translate3d(12px, 158px, 0)");
    expect(ghost.querySelector(".branch-drag-ghost-source")?.textContent).toBe(longSource);
    expect(ghost.querySelector(".branch-drag-ghost-target")?.textContent).toBe(longTarget);

    // Near top-left corner clamps to VIEWPORT_PADDING (12px).
    feedback.update(-50, -50, null);
    expect(ghost.style.transform).toBe("translate3d(12px, 12px, 0)");

    feedback.destroy();
  });

  it("clears all DOM attributes and removes the ghost on destroy, ignoring subsequent calls", () => {
    const sourceEl = document.createElement("span");
    const targetHost = document.createElement("div");
    document.body.append(sourceEl, targetHost);

    const feedback = createBranchDragFeedback({ name: "feature", kind: BranchKind.Local }, sourceEl);
    feedback.mount(40, 40);
    feedback.update(50, 50, {
      host: targetHost,
      target: { kind: "commit", sha: "abc1234", shortSha: "abc1234" },
    });

    feedback.destroy();
    feedback.destroy(); // idempotent

    expect(document.querySelector(`.${BRANCH_DRAG_GHOST_CLASS}`)).toBeNull();
    expect(sourceEl.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);
    expect(targetHost.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);

    // Post-destroy mount/update must be no-ops.
    feedback.mount(60, 60);
    feedback.update(70, 70, {
      host: targetHost,
      target: { kind: "commit", sha: "abc1234", shortSha: "abc1234" },
    });
    expect(document.querySelector(`.${BRANCH_DRAG_GHOST_CLASS}`)).toBeNull();
    expect(sourceEl.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);
    expect(targetHost.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
  });

  it("does not touch sourceEl if destroyed before mount (below-threshold click)", () => {
    const sourceEl = document.createElement("span");
    sourceEl.setAttribute(DRAG_SOURCE_ATTR, "external");
    document.body.appendChild(sourceEl);

    const feedback = createBranchDragFeedback({ name: "feature", kind: BranchKind.Local }, sourceEl);
    feedback.destroy();
    expect(sourceEl.getAttribute(DRAG_SOURCE_ATTR)).toBe("external");
  });
});
