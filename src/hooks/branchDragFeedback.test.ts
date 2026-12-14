import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { BranchKind } from "@/lib/api";
import {
  DRAG_SOURCE_ATTR,
  DRAG_SURFACE_ATTR,
  DROP_TARGET_ACTIVE_ATTR,
  refDropTargetAttrs,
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

  it("flips ghost away from right/bottom edges and clamps in narrow viewports with truncation classes", () => {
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
    // Horizontal cannot fit on the left (310 - 14 - 296 = 0 < 12) so clamps to 12;
    // vertical flips above the cursor (190 - 14 - 30 = 146) so it does not cover the target.
    expect(ghost.style.transform).toBe("translate3d(12px, 146px, 0)");
    expect(ghost.className).toContain("max-w-[min(360px,calc(100vw-24px))]");
    const sourceSpan = ghost.querySelector(".branch-drag-ghost-source")!;
    const targetSpan = ghost.querySelector(".branch-drag-ghost-target")!;
    expect(sourceSpan.textContent).toBe(longSource);
    expect(sourceSpan.className).toContain("truncate");
    expect(targetSpan.textContent).toBe(longTarget);
    expect(targetSpan.className).toContain("truncate");
    expect(targetSpan.className).toContain("data-[target-kind=commit]:shrink-0");

    // Near top-left corner clamps to VIEWPORT_PADDING (12px).
    feedback.update(-50, -50, null);
    expect(ghost.style.transform).toBe("translate3d(12px, 12px, 0)");

    feedback.destroy();
  });

  it("positions ghost cleanly at all four viewport corners without obscuring the pointer", () => {
    setViewport(800, 600);
    const feedback = createBranchDragFeedback({ name: "feature", kind: BranchKind.Local }, null);
    feedback.mount(20, 20);
    const ghost = document.querySelector(`.${BRANCH_DRAG_GHOST_CLASS}`) as HTMLDivElement;
    mockRect(ghost, 140, 28);

    // Top-left: stays bottom-right of pointer.
    feedback.update(20, 20, null);
    expect(ghost.style.transform).toBe("translate3d(34px, 34px, 0)");

    // Top-right: flips left of pointer (760 - 14 - 140 = 606).
    feedback.update(760, 20, null);
    expect(ghost.style.transform).toBe("translate3d(606px, 34px, 0)");

    // Bottom-left: flips above pointer (580 - 14 - 28 = 538).
    feedback.update(20, 580, null);
    expect(ghost.style.transform).toBe("translate3d(34px, 538px, 0)");

    // Bottom-right: flips both left and above pointer.
    feedback.update(760, 580, null);
    expect(ghost.style.transform).toBe("translate3d(606px, 538px, 0)");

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

  it("caches ghost dimensions across pointer moves and remeasures on content or viewport change", () => {
    const commitA = document.createElement("div");
    const commitB = document.createElement("div");
    document.body.append(commitA, commitB);

    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 140,
      bottom: 28,
      width: 140,
      height: 28,
      toJSON: () => ({}),
    });

    const matchA: BranchDropTargetMatch = {
      host: commitA,
      target: { kind: "commit", sha: "a4e2c19000", shortSha: "a4e2c19" },
    };
    const feedback = createBranchDragFeedback({ name: "feature", kind: BranchKind.Local }, null);

    // Single-pass mount with initial match measures once and sets active target + chip.
    feedback.mount(50, 50, matchA);
    expect(rectSpy).toHaveBeenCalledTimes(1);
    expect(commitA.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(document.querySelector(`.${BRANCH_DRAG_GHOST_CLASS}`)?.textContent).toBe("feature → a4e2c19");

    // Repeated moves over the same target at the same viewport reuse cached geometry.
    feedback.update(80, 90, matchA);
    feedback.update(120, 140, matchA);
    feedback.update(160, 190, matchA);
    expect(rectSpy).toHaveBeenCalledTimes(1);

    // Target content change triggers remeasurement.
    feedback.update(160, 190, {
      host: commitB,
      target: { kind: "commit", sha: "c3f91a2000", shortSha: "c3f91a2" },
    });
    expect(rectSpy).toHaveBeenCalledTimes(2);

    // Viewport resize triggers remeasurement.
    setViewport(800, 600);
    feedback.update(160, 190, {
      host: commitB,
      target: { kind: "commit", sha: "c3f91a2000", shortSha: "c3f91a2" },
    });
    expect(rectSpy).toHaveBeenCalledTimes(3);

    feedback.destroy();
  });

  it("reapplies drag-source dimming when the source remounts inside its originating surface only", () => {
    const graphSurface = document.createElement("div");
    graphSurface.setAttribute(DRAG_SURFACE_ATTR, "graph");
    const navSurface = document.createElement("div");
    navSurface.setAttribute(DRAG_SURFACE_ATTR, "navigator");
    document.body.append(graphSurface, navSurface);

    const makeRef = (parent: HTMLElement) => {
      const el = document.createElement("span");
      for (const [k, v] of Object.entries(refDropTargetAttrs("feature/token-refresh", BranchKind.Local))) {
        el.setAttribute(k, v);
      }
      parent.appendChild(el);
      return el;
    };

    const graphPill1 = makeRef(graphSurface);
    const navRow = makeRef(navSurface);

    const feedback = createBranchDragFeedback(
      { name: "feature/token-refresh", kind: BranchKind.Local },
      graphPill1,
    );
    feedback.mount(50, 50);
    expect(graphPill1.getAttribute(DRAG_SOURCE_ATTR)).toBe("true");
    expect(navRow.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);

    // Virtualizer unmounts the graph pill: pointermove `update()` must not scan
    // the DOM, and navigator row must stay untouched.
    const querySpy = vi.spyOn(graphSurface, "querySelectorAll");
    graphPill1.remove();
    feedback.update(60, 60, null);
    feedback.update(70, 70, null);
    expect(querySpy).not.toHaveBeenCalled();
    expect(navRow.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);

    // Virtualizer scrolls back and mounts a fresh graph pill; syncSource() recovers it.
    const graphPill2 = makeRef(graphSurface);
    feedback.syncSource();
    expect(querySpy).toHaveBeenCalledTimes(1);
    expect(graphPill2.getAttribute(DRAG_SOURCE_ATTR)).toBe("true");
    expect(navRow.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);

    // Cleanup clears the remounted source element.
    feedback.destroy();
    expect(graphPill2.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);
  });
});
