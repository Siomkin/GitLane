import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { RepoSummary } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { MenuKind, useUi } from "@/store/ui";
import { beginBranchPointerDrag } from "./branchPointerDrag";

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

afterEach(() => {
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
