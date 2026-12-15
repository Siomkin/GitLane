import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { RepoSummary } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { MenuKind, useUi } from "@/store/ui";
import { DRAG_SOURCE_ATTR, DRAG_SURFACE_ATTR, DROP_TARGET_ACTIVE_ATTR } from "@/lib/branchDragTargets";
import { BRANCH_DRAG_GHOST_CLASS } from "./branchDragFeedback";
import {
  beginBranchPointerDrag,
  getActiveBranchDrag,
  subscribeBranchDrag,
} from "./branchPointerDrag";

// The pointer gesture controller (the HTML5 dnd replacement — issue #717):
// arms from a pointerdown, starts the drag past a movement threshold, hit-tests
// data-attribute targets at release, and opens the same action menu the old
// handlers did. Real store, real DOM bubbling — no mocks.

const realUiSlice = {
  menu: useUi.getState().menu,
  draggingFrom: useUi.getState().draggingFrom,
};
const realRepoSummary = useRepo.getState().summary;

const stubSummary = (path: string): RepoSummary => ({
  path,
  workdir: path,
  headBranch: "main",
  headOid: "abc123",
  detached: false,
  unborn: false,
  isWorktree: false,
  mainPath: null,
});

const stubPointerDown = (over: Partial<ReactPointerEvent<HTMLElement>> = {}) =>
  ({
    button: 0,
    clientX: 5,
    clientY: 5,
    stopPropagation: vi.fn(),
    ...over,
  }) as unknown as ReactPointerEvent<HTMLElement>;

/** Arm the controller and carry the press past the drag threshold. */
const armDrag = (
  source: { name: string; kind: "local" | "remote" },
  eventOver: Partial<ReactPointerEvent<HTMLElement>> = {},
) => {
  beginBranchPointerDrag({ source, event: stubPointerDown(eventOver) });
  window.dispatchEvent(new PointerEvent("pointermove", { clientX: 40, clientY: 40, bubbles: true }));
};

const makeTarget = (attrs: Record<string, string>, parent?: HTMLElement) => {
  const el = document.createElement("div");
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  (parent ?? document.body).appendChild(el);
  return el;
};

const refTarget = (name: string, kind: string, parent?: HTMLElement) =>
  makeTarget(
    {
      "data-branch-drop-target": "ref",
      "data-target-ref-kind": kind,
      "data-target-name": name,
    },
    parent,
  );

const releaseOn = (target: Element, x = 60, y = 70) =>
  target.dispatchEvent(new PointerEvent("pointerup", { clientX: x, clientY: y, bubbles: true }));

const actionMenuOf = () => {
  const menu = useUi.getState().menu;
  return menu?.kind === MenuKind.Action ? menu.state : null;
};

beforeEach(() => {
  document.body.innerHTML = "";
});

const originalElementFromPoint = Object.getOwnPropertyDescriptor(document, "elementFromPoint");

const mockElementFromPoint = (impl: (x: number, y: number) => Element | null) => {
  const spy = vi.fn(impl);
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    writable: true,
    value: spy,
  });
  return spy;
};

const commitTarget = (sha: string, shortSha: string, parent?: HTMLElement) =>
  makeTarget(
    {
      "data-branch-drop-target": "commit",
      "data-target-sha": sha,
      "data-target-short-sha": shortSha,
    },
    parent,
  );

const ghostEl = () => document.querySelector(`.${BRANCH_DRAG_GHOST_CLASS}`);

const mockAnimationFrames = () => {
  const queue = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    const id = nextId++;
    queue.set(id, cb);
    return id;
  });
  const cafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    queue.delete(id);
  });
  const flush = () => {
    const entries = Array.from(queue.entries());
    queue.clear();
    for (const [, cb] of entries) cb(16);
  };
  return { rafSpy, cafSpy, queue, flush };
};

afterEach(() => {
  if (originalElementFromPoint) {
    Object.defineProperty(document, "elementFromPoint", originalElementFromPoint);
  } else {
    delete (document as Partial<Document>).elementFromPoint;
  }
  vi.restoreAllMocks();
  useUi.setState(realUiSlice);
  useRepo.setState({ summary: realRepoSummary });
  document.body.innerHTML = "";
});

describe("branchPointerDrag", () => {
  it("drops a local branch on a local ref target: menu opens, drag clears", () => {
    const target = refTarget("main", "local");
    armDrag({ name: "feature", kind: "local" });
    expect(useUi.getState().draggingFrom).toEqual({ name: "feature", kind: "local" });

    releaseOn(target, 61, 62);
    expect(actionMenuOf()).toMatchObject({
      x: 61,
      y: 62,
      from: { name: "feature", kind: "local" },
      to: { kind: "local", name: "main" },
    });
    // openMenu clears the drag in the same store write.
    expect(useUi.getState().draggingFrom).toBeNull();
  });

  it("drops a local branch on a commit target as a commit `to`", () => {
    const target = makeTarget({
      "data-branch-drop-target": "commit",
      "data-target-sha": "c1",
      "data-target-short-sha": "c1",
    });
    armDrag({ name: "feature", kind: "local" });
    releaseOn(target);
    expect(actionMenuOf()).toMatchObject({
      from: { name: "feature", kind: "local" },
      to: { kind: "commit", sha: "c1", shortSha: "c1" },
    });
  });

  it("never opens a menu for remote → commit (read-only source)", () => {
    const target = makeTarget({
      "data-branch-drop-target": "commit",
      "data-target-sha": "c1",
      "data-target-short-sha": "c1",
    });
    armDrag({ name: "origin/feature", kind: "remote" });
    releaseOn(target);
    expect(actionMenuOf()).toBeNull();
    expect(useUi.getState().draggingFrom).toBeNull();
  });

  it("never opens a menu for remote → remote", () => {
    const target = refTarget("origin/develop", "remote");
    armDrag({ name: "origin/feature", kind: "remote" });
    releaseOn(target);
    expect(actionMenuOf()).toBeNull();
    expect(useUi.getState().draggingFrom).toBeNull();
  });

  it("never drops a ref onto itself", () => {
    const target = refTarget("feature", "local");
    armDrag({ name: "feature", kind: "local" });
    releaseOn(target);
    expect(actionMenuOf()).toBeNull();
    expect(useUi.getState().draggingFrom).toBeNull();
  });

  it("resolves a nested target to the innermost host (pill over row)", () => {
    // The old pill stopPropagation: a drop landing on a pill inside a
    // droppable row belongs to the pill, not the row beneath it.
    const row = makeTarget({
      "data-branch-drop-target": "commit",
      "data-target-sha": "row-sha",
      "data-target-short-sha": "row",
    });
    const pill = refTarget("main", "local", row);
    armDrag({ name: "feature", kind: "local" });
    releaseOn(pill);
    expect(actionMenuOf()).toMatchObject({ to: { kind: "local", name: "main" } });
  });

  it("clears the drag when released over nothing droppable", () => {
    armDrag({ name: "feature", kind: "local" });
    window.dispatchEvent(new PointerEvent("pointerup", { clientX: 10, clientY: 10, bubbles: true }));
    expect(actionMenuOf()).toBeNull();
    expect(useUi.getState().draggingFrom).toBeNull();
  });

  it("Escape cancels a live drag ahead of document capture listeners (e.g. BranchNavigator useDismiss)", () => {
    const documentEscape = vi.fn((e: KeyboardEvent) => e.stopPropagation());
    document.addEventListener("keydown", documentEscape, true);
    try {
      armDrag({ name: "feature", kind: "local" });
      expect(useUi.getState().draggingFrom).toEqual({ name: "feature", kind: "local" });
      expect(document.body.classList.contains("branch-pointer-drag-active")).toBe(true);

      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

      expect(useUi.getState().draggingFrom).toBeNull();
      expect(document.body.classList.contains("branch-pointer-drag-active")).toBe(false);
      expect(documentEscape).not.toHaveBeenCalled();
      expect(actionMenuOf()).toBeNull();
    } finally {
      document.removeEventListener("keydown", documentEscape, true);
    }
  });

  it("ignores pointer events from a different pointerId while dragging", () => {
    const target = refTarget("main", "local");
    beginBranchPointerDrag({
      source: { name: "feature", kind: "local" },
      event: stubPointerDown({ pointerId: 1 }),
    });
    window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 40, clientY: 40, bubbles: true }));
    expect(useUi.getState().draggingFrom).toEqual({ name: "feature", kind: "local" });

    // A second finger/pen lifting must not end or complete pointer 1's drag.
    target.dispatchEvent(new PointerEvent("pointerup", { pointerId: 2, clientX: 60, clientY: 70, bubbles: true }));
    expect(useUi.getState().draggingFrom).toEqual({ name: "feature", kind: "local" });
    expect(actionMenuOf()).toBeNull();

    // Pointer 1 lifting completes the drop.
    target.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: 60, clientY: 70, bubbles: true }));
    expect(actionMenuOf()).toMatchObject({ to: { kind: "local", name: "main" } });
    expect(useUi.getState().draggingFrom).toBeNull();
  });

  it("cancels a live drag when the active repository switches mid-gesture", () => {
    const target = refTarget("main", "local");
    useRepo.setState({ summary: stubSummary("/repos/a") });
    armDrag({ name: "feature-from-a", kind: "local" });
    expect(useUi.getState().draggingFrom).toEqual({ name: "feature-from-a", kind: "local" });
    expect(document.body.classList.contains("branch-pointer-drag-active")).toBe(true);

    // Switching tabs (e.g. via keyboard shortcut) changes the active repo and
    // clears overlays; releasing over repo B's target must never open an action
    // menu using repo A's branch.
    useRepo.setState({ summary: stubSummary("/repos/b") });
    expect(useUi.getState().draggingFrom).toBeNull();
    expect(document.body.classList.contains("branch-pointer-drag-active")).toBe(false);

    releaseOn(target);
    expect(actionMenuOf()).toBeNull();
  });

  it("cancels an armed pre-threshold drag if the active repository switches before crossing threshold", () => {
    const target = refTarget("main", "local");
    useRepo.setState({ summary: stubSummary("/repos/a") });
    beginBranchPointerDrag({
      source: { name: "feature-from-a", kind: "local" },
      event: stubPointerDown(),
    });

    useRepo.setState({ summary: stubSummary("/repos/b") });
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 40, clientY: 40, bubbles: true }));
    releaseOn(target);

    expect(useUi.getState().draggingFrom).toBeNull();
    expect(actionMenuOf()).toBeNull();
  });

  it("window blur cancels a live drag", () => {
    armDrag({ name: "feature", kind: "local" });
    window.dispatchEvent(new Event("blur"));
    expect(useUi.getState().draggingFrom).toBeNull();
  });

  it("pointercancel cancels a live drag", () => {
    armDrag({ name: "feature", kind: "local" });
    window.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }));
    expect(useUi.getState().draggingFrom).toBeNull();
  });

  it("a press below the threshold never becomes a drag", () => {
    const target = refTarget("main", "local");
    beginBranchPointerDrag({ source: { name: "feature", kind: "local" }, event: stubPointerDown() });
    // Small jitter, then release over a valid target: a click, not a drop.
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 8, clientY: 6, bubbles: true }));
    releaseOn(target);
    expect(useUi.getState().draggingFrom).toBeNull();
    expect(actionMenuOf()).toBeNull();
  });

  it("a non-primary button never arms the gesture", () => {
    const target = refTarget("main", "local");
    armDrag({ name: "feature", kind: "local" }, { button: 2 });
    releaseOn(target);
    expect(useUi.getState().draggingFrom).toBeNull();
    expect(actionMenuOf()).toBeNull();
  });

  it("honors the stopPropagation option", () => {
    const stopPropagation = vi.fn();
    beginBranchPointerDrag({
      source: { name: "feature", kind: "local" },
      event: stubPointerDown({ stopPropagation }),
      stopPropagation: true,
    });
    expect(stopPropagation).toHaveBeenCalled();
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 40, clientY: 40, bubbles: true }));
    window.dispatchEvent(new PointerEvent("pointerup", { clientX: 40, clientY: 40, bubbles: true }));
    expect(useUi.getState().draggingFrom).toBeNull();
  });
});

describe("branchPointerDrag live feedback", () => {
  it("transitions active highlight and ghost text across commit rows, ref pills, and empty chrome", () => {
    const sourceEl = refTarget("feature/token-refresh", "local");
    const rowA = commitTarget("a4e2c19000", "a4e2c19");
    const rowB = commitTarget("c3f91a2000", "c3f91a2");
    const pillB = refTarget("fix/race-cleanup", "local", rowB);
    const chrome = document.createElement("div");
    document.body.appendChild(chrome);

    beginBranchPointerDrag({
      source: { name: "feature/token-refresh", kind: "local" },
      event: stubPointerDown({ currentTarget: sourceEl }),
    });
    // Below threshold: no source dimming, no ghost.
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 7, clientY: 6, bubbles: true }));
    expect(sourceEl.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);
    expect(ghostEl()).toBeNull();

    // Hover bare commit row A.
    rowA.dispatchEvent(new PointerEvent("pointermove", { clientX: 40, clientY: 40, bubbles: true }));
    expect(sourceEl.getAttribute(DRAG_SOURCE_ATTR)).toBe("true");
    expect(rowA.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(rowB.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(ghostEl()?.textContent).toBe("feature/token-refresh → a4e2c19");

    // Move to bare commit row B.
    rowB.dispatchEvent(new PointerEvent("pointermove", { clientX: 40, clientY: 70, bubbles: true }));
    expect(rowA.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(rowB.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(ghostEl()?.textContent).toBe("feature/token-refresh → c3f91a2");

    // Move onto ref pill inside row B: only pill highlights, row B clears.
    pillB.dispatchEvent(new PointerEvent("pointermove", { clientX: 45, clientY: 70, bubbles: true }));
    expect(rowB.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(pillB.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(ghostEl()?.textContent).toBe("feature/token-refresh → fix/race-cleanup");

    // Move over empty chrome: clears highlight and target chip.
    chrome.dispatchEvent(new PointerEvent("pointermove", { clientX: 10, clientY: 10, bubbles: true }));
    expect(pillB.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(ghostEl()?.textContent).toBe("feature/token-refresh");

    // Release outside any target cleans up everything.
    chrome.dispatchEvent(new PointerEvent("pointerup", { clientX: 10, clientY: 10, bubbles: true }));
    expect(ghostEl()).toBeNull();
    expect(sourceEl.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);
  });

  it("never highlights bare commits when dragging a remote ref or invalid nested ref pills", () => {
    const row = commitTarget("a4e2c19000", "a4e2c19");
    const remotePill = refTarget("origin/main", "remote", row);
    const selfPill = refTarget("feature/token-refresh", "local", row);

    // Remote ref over bare commit row and remote pill.
    armDrag({ name: "origin/develop", kind: "remote" });
    row.dispatchEvent(new PointerEvent("pointermove", { clientX: 50, clientY: 50, bubbles: true }));
    expect(row.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(ghostEl()?.textContent).toBe("origin/develop");

    remotePill.dispatchEvent(new PointerEvent("pointermove", { clientX: 55, clientY: 50, bubbles: true }));
    expect(remotePill.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(row.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    releaseOn(remotePill, 55, 50);
    expect(actionMenuOf()).toBeNull();

    // Local ref over its own nested pill must not fall through to the enclosing commit row.
    armDrag({ name: "feature/token-refresh", kind: "local" });
    selfPill.dispatchEvent(new PointerEvent("pointermove", { clientX: 60, clientY: 50, bubbles: true }));
    expect(selfPill.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(row.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(ghostEl()?.textContent).toBe("feature/token-refresh");
    releaseOn(selfPill, 60, 50);
    expect(actionMenuOf()).toBeNull();
  });

  it("agrees between ghost target and ActionMenu destination under pointer capture via elementFromPoint", () => {
    const sourceEl = refTarget("feature/token-refresh", "local");
    const commitRow = commitTarget("a4e2c19000", "a4e2c19");
    mockElementFromPoint(() => commitRow);

    beginBranchPointerDrag({
      source: { name: "feature/token-refresh", kind: "local" },
      event: stubPointerDown({ currentTarget: sourceEl }),
    });
    // Under pointer capture, event.target stays on sourceEl while coordinates sit over commitRow.
    sourceEl.dispatchEvent(new PointerEvent("pointermove", { clientX: 120, clientY: 180, bubbles: true }));
    expect(commitRow.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(ghostEl()?.textContent).toBe("feature/token-refresh → a4e2c19");

    sourceEl.dispatchEvent(new PointerEvent("pointerup", { clientX: 120, clientY: 180, bubbles: true }));
    expect(actionMenuOf()).toMatchObject({
      from: { name: "feature/token-refresh", kind: "local" },
      to: { kind: "commit", sha: "a4e2c19000", shortSha: "a4e2c19" },
    });
    expect(commitRow.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(sourceEl.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);
    expect(ghostEl()).toBeNull();
  });

  it("re-evaluates hovered target via coalesced rAF after capture-phase scroll and cancels pending rAF on cleanup", () => {
    const scrollContainer = document.createElement("div");
    document.body.appendChild(scrollContainer);
    const rowA = commitTarget("a4e2c19000", "a4e2c19", scrollContainer);
    let hitEl: Element | null = rowA;
    mockElementFromPoint(() => hitEl);

    const { rafSpy, cafSpy, queue, flush } = mockAnimationFrames();

    const sourceEl = refTarget("feature/token-refresh", "local");
    beginBranchPointerDrag({
      source: { name: "feature/token-refresh", kind: "local" },
      event: stubPointerDown({ currentTarget: sourceEl }),
    });
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 80, clientY: 90, bubbles: true }));
    expect(rowA.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(ghostEl()?.textContent).toBe("feature/token-refresh → a4e2c19");

    // Scroll events on a child container do not bubble; capture-phase listener catches them and coalesces to 1 rAF.
    scrollContainer.dispatchEvent(new Event("scroll", { bubbles: false }));
    scrollContainer.dispatchEvent(new Event("scroll", { bubbles: false }));
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Simulate virtualizer mounting rowC after the scroll event but before rAF runs.
    const rowC = commitTarget("c3f91a2000", "c3f91a2", scrollContainer);
    hitEl = rowC;
    flush();

    expect(rowA.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(rowC.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(ghostEl()?.textContent).toBe("feature/token-refresh → c3f91a2");

    // A second scroll followed immediately by Escape cancels the pending rAF.
    scrollContainer.dispatchEvent(new Event("scroll", { bubbles: false }));
    expect(rafSpy).toHaveBeenCalledTimes(2);
    const pendingId = Array.from(queue.keys())[0]!;

    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(cafSpy).toHaveBeenCalledWith(pendingId);
    expect(queue.size).toBe(0);
    expect(rowC.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(sourceEl.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);
    expect(ghostEl()).toBeNull();
  });

  it("cleans up ghost, active target, and source marker on every abort path", () => {
    const paths: Array<{ name: string; trigger: () => void }> = [
      {
        name: "Escape",
        trigger: () =>
          document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })),
      },
      {
        name: "pointercancel",
        trigger: () => window.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true })),
      },
      {
        name: "window blur",
        trigger: () => window.dispatchEvent(new Event("blur")),
      },
      {
        name: "repo switch",
        trigger: () => useRepo.setState({ summary: stubSummary("/repos/switched") }),
      },
      {
        name: "external draggingFrom clear",
        trigger: () => useUi.getState().clearDrag(),
      },
    ];

    for (const { name, trigger } of paths) {
      useRepo.setState({ summary: stubSummary(`/repos/${name}`) });
      const sourceEl = refTarget("feature/token-refresh", "local");
      const row = commitTarget("a4e2c19000", "a4e2c19");
      beginBranchPointerDrag({
        source: { name: "feature/token-refresh", kind: "local" },
        event: stubPointerDown({ currentTarget: sourceEl }),
      });
      row.dispatchEvent(new PointerEvent("pointermove", { clientX: 40, clientY: 40, bubbles: true }));
      expect(ghostEl(), `${name}: ghost mounted`).not.toBeNull();
      expect(row.getAttribute(DROP_TARGET_ACTIVE_ATTR), `${name}: row active`).toBe("true");
      expect(sourceEl.getAttribute(DRAG_SOURCE_ATTR), `${name}: source marked`).toBe("true");

      trigger();

      expect(ghostEl(), `${name}: ghost removed`).toBeNull();
      expect(row.hasAttribute(DROP_TARGET_ACTIVE_ATTR), `${name}: row cleared`).toBe(false);
      expect(sourceEl.hasAttribute(DRAG_SOURCE_ATTR), `${name}: source cleared`).toBe(false);
      expect(useUi.getState().draggingFrom, `${name}: store cleared`).toBeNull();
    }
  });

  it("refreshes target when virtualized rows commit after the initial scroll rAF (useFlushSync: false)", async () => {
    const graphSurface = document.createElement("div");
    graphSurface.setAttribute(DRAG_SURFACE_ATTR, "graph");
    document.body.appendChild(graphSurface);
    const rowA = commitTarget("a4e2c19000", "a4e2c19", graphSurface);
    let hitEl: Element | null = rowA;
    mockElementFromPoint(() => hitEl);

    const { flush } = mockAnimationFrames();

    const sourceEl = refTarget("feature/token-refresh", "local", graphSurface);
    beginBranchPointerDrag({
      source: { name: "feature/token-refresh", kind: "local" },
      event: stubPointerDown({ currentTarget: sourceEl }),
    });
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 80, clientY: 90, bubbles: true }));
    expect(rowA.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(ghostEl()?.textContent).toBe("feature/token-refresh → a4e2c19");

    // Scroll occurs and rAF #1 fires BEFORE React commits the newly virtualized row.
    hitEl = graphSurface;
    graphSurface.dispatchEvent(new Event("scroll", { bubbles: false }));
    flush();
    expect(rowA.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(ghostEl()?.textContent).toBe("feature/token-refresh");

    // Later, React commits rowC into the virtualized surface with no further scroll/pointermove.
    const rowC = commitTarget("c3f91a2000", "c3f91a2", graphSurface);
    hitEl = rowC;
    await Promise.resolve(); // allow MutationObserver microtask to fire
    flush();

    expect(rowC.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(ghostEl()?.textContent).toBe("feature/token-refresh → c3f91a2");

    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(rowC.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(ghostEl()).toBeNull();
  });

  it("reapplies source dimming on scroll-away and scroll-back remount within the originating surface", async () => {
    const graphSurface = document.createElement("div");
    graphSurface.setAttribute(DRAG_SURFACE_ATTR, "graph");
    const navSurface = document.createElement("div");
    navSurface.setAttribute(DRAG_SURFACE_ATTR, "navigator");
    document.body.append(graphSurface, navSurface);

    const sourceEl1 = refTarget("feature/token-refresh", "local", graphSurface);
    const navSibling = refTarget("feature/token-refresh", "local", navSurface);

    const { rafSpy, flush } = mockAnimationFrames();

    beginBranchPointerDrag({
      source: { name: "feature/token-refresh", kind: "local" },
      event: stubPointerDown({ currentTarget: sourceEl1 }),
    });
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 80, clientY: 90, bubbles: true }));
    expect(sourceEl1.getAttribute(DRAG_SOURCE_ATTR)).toBe("true");
    expect(navSibling.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);

    // Scroll away: original source row unmounts.
    sourceEl1.remove();
    await Promise.resolve();
    flush();
    expect(navSibling.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);

    // Scroll back: React mounts a new source pill in the graph surface.
    const sourceEl2 = refTarget("feature/token-refresh", "local", graphSurface);
    await Promise.resolve();
    flush();
    expect(sourceEl2.getAttribute(DRAG_SOURCE_ATTR)).toBe("true");
    expect(navSibling.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);

    // Escape clears the remounted source and disconnects the observer.
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(sourceEl2.hasAttribute(DRAG_SOURCE_ATTR)).toBe(false);

    const callsAfterCleanup = rafSpy.mock.calls.length;
    commitTarget("d4e5f6a000", "d4e5f6a", graphSurface);
    await Promise.resolve();
    expect(rafSpy.mock.calls.length).toBe(callsAfterCleanup);
  });

  it("refreshes hovered target and ghost on window resize with a stationary pointer and detaches listener on cleanup", () => {
    const rowA = commitTarget("a4e2c19000", "a4e2c19");
    const rowB = commitTarget("c3f91a2000", "c3f91a2");
    let hitEl: Element | null = rowA;
    mockElementFromPoint(() => hitEl);

    const { rafSpy, flush } = mockAnimationFrames();

    const sourceEl = refTarget("feature/token-refresh", "local");
    beginBranchPointerDrag({
      source: { name: "feature/token-refresh", kind: "local" },
      event: stubPointerDown({ currentTarget: sourceEl }),
    });
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 80, clientY: 90, bubbles: true }));
    expect(rowA.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(ghostEl()?.textContent).toBe("feature/token-refresh → a4e2c19");

    // Window resize shifts rowB under the stationary pointer without pointermove or DOM mutation.
    hitEl = rowB;
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("resize")); // coalesced to one rAF
    expect(rafSpy).toHaveBeenCalledTimes(1);
    flush();

    expect(rowA.hasAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe(false);
    expect(rowB.getAttribute(DROP_TARGET_ACTIVE_ATTR)).toBe("true");
    expect(ghostEl()?.textContent).toBe("feature/token-refresh → c3f91a2");

    // Cleanup detaches the resize listener.
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    const callsAfterCleanup = rafSpy.mock.calls.length;
    window.dispatchEvent(new Event("resize"));
    expect(rafSpy.mock.calls.length).toBe(callsAfterCleanup);
  });

  it("publishes active drag state via getActiveBranchDrag and subscribeBranchDrag across all lifecycles", () => {
    const listener = vi.fn();
    const unsub = subscribeBranchDrag(listener);
    try {
      expect(getActiveBranchDrag()).toBeNull();

      // Below-threshold press + Escape never activates activeDrag or notifies listeners.
      const elA = refTarget("alpha", "local");
      beginBranchPointerDrag({
        source: { name: "alpha", kind: "local" },
        event: stubPointerDown({ currentTarget: elA }),
      });
      expect(getActiveBranchDrag()).toBeNull();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      expect(getActiveBranchDrag()).toBeNull();
      expect(listener).not.toHaveBeenCalled();

      // Crossing the threshold publishes { source, sourceEl, x, y } once (subsequent
      // moves do not re-notify listeners), and pointerup clears it.
      beginBranchPointerDrag({
        source: { name: "alpha", kind: "local" },
        event: stubPointerDown({ currentTarget: elA }),
      });
      window.dispatchEvent(new PointerEvent("pointermove", { clientX: 40, clientY: 40, bubbles: true }));
      expect(getActiveBranchDrag()).toEqual({
        source: { name: "alpha", kind: "local" },
        sourceEl: elA,
        x: 40,
        y: 40,
      });
      expect(listener).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new PointerEvent("pointermove", { clientX: 90, clientY: 120, bubbles: true }));
      expect(listener).toHaveBeenCalledTimes(1);

      releaseOn(document.body);
      expect(getActiveBranchDrag()).toBeNull();
      expect(listener).toHaveBeenCalledTimes(2);

      // Escape and blur both clear an active drag cleanly.
      armDrag({ name: "beta", kind: "local" }, { currentTarget: elA });
      expect(getActiveBranchDrag()?.source.name).toBe("beta");
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      expect(getActiveBranchDrag()).toBeNull();

      armDrag({ name: "gamma", kind: "local" }, { currentTarget: elA });
      expect(getActiveBranchDrag()?.source.name).toBe("gamma");
      window.dispatchEvent(new Event("blur"));
      expect(getActiveBranchDrag()).toBeNull();
    } finally {
      unsub();
    }
  });
});
