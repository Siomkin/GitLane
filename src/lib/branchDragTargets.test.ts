import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { BranchKind } from "@/lib/api";
import {
  DRAG_SOURCE_ATTR,
  DRAG_SURFACE_ATTR,
  DROP_TARGET_ACTIVE_ATTR,
  DROP_TARGET_ATTR,
  branchDropAllows,
  commitDropTargetAttrs,
  dragSurfaceAttrs,
  findBranchDropTargetMatch,
  refDropTargetAttrs,
  resolveBranchDropTargetAtPoint,
} from "./branchDragTargets";

const makeHost = (attrs: Record<string, string>, parent?: HTMLElement) => {
  const el = document.createElement("div");
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  (parent ?? document.body).appendChild(el);
  return el;
};

const originalElementFromPoint = Object.getOwnPropertyDescriptor(document, "elementFromPoint");

function mockElementFromPoint(impl: (x: number, y: number) => Element | null) {
  const spy = vi.fn(impl);
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    writable: true,
    value: spy,
  });
  return spy;
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  if (originalElementFromPoint) {
    Object.defineProperty(document, "elementFromPoint", originalElementFromPoint);
  } else {
    delete (document as Partial<Document>).elementFromPoint;
  }
  document.body.innerHTML = "";
});

describe("branchDragTargets", () => {
  it("exports the expected active-target, drag-source, and drag-surface attributes", () => {
    expect(DROP_TARGET_ACTIVE_ATTR).toBe("data-branch-drop-active");
    expect(DRAG_SOURCE_ATTR).toBe("data-branch-drag-source");
    expect(DRAG_SURFACE_ATTR).toBe("data-branch-drag-surface");
    expect(dragSurfaceAttrs("graph")).toEqual({ "data-branch-drag-surface": "graph" });
    expect(dragSurfaceAttrs("navigator")).toEqual({ "data-branch-drag-surface": "navigator" });
  });

  it("findBranchDropTargetMatch returns host and decoded target for direct and nested elements", () => {
    const row = makeHost(commitDropTargetAttrs("a4e2c19000", "a4e2c19"));
    const summary = document.createElement("span");
    row.appendChild(summary);

    const commitMatch = findBranchDropTargetMatch(summary);
    expect(commitMatch).toEqual({
      host: row,
      target: { kind: "commit", sha: "a4e2c19000", shortSha: "a4e2c19" },
    });

    const pill = makeHost(refDropTargetAttrs("fix/race-cleanup", BranchKind.Local), row);
    const label = document.createElement("span");
    pill.appendChild(label);

    const refMatch = findBranchDropTargetMatch(label);
    expect(refMatch).toEqual({
      host: pill,
      target: { kind: "ref", refKind: BranchKind.Local, name: "fix/race-cleanup" },
    });
  });

  it("returns null for non-targets and malformed drop-target attributes", () => {
    const plain = document.createElement("div");
    document.body.appendChild(plain);
    expect(findBranchDropTargetMatch(plain)).toBeNull();
    expect(findBranchDropTargetMatch(null)).toBeNull();

    const malformed = makeHost({ [DROP_TARGET_ATTR]: "ref", "data-target-name": "main" });
    expect(findBranchDropTargetMatch(malformed)).toBeNull();

    const malformedCommit = makeHost({ [DROP_TARGET_ATTR]: "commit", "data-target-sha": "abc" });
    expect(findBranchDropTargetMatch(malformedCommit)).toBeNull();
  });

  it("resolves coordinates via elementFromPoint even when pointer capture retargets fallbackTarget to the source", () => {
    const sourcePill = makeHost(refDropTargetAttrs("feature/token-refresh", BranchKind.Local));
    const commitRow = makeHost(commitDropTargetAttrs("a4e2c19000", "a4e2c19"));
    const child = document.createElement("span");
    commitRow.appendChild(child);

    const spy = mockElementFromPoint(() => child);
    const match = resolveBranchDropTargetAtPoint(120, 240, sourcePill);

    expect(spy).toHaveBeenCalledWith(120, 240);
    expect(match).toEqual({
      host: commitRow,
      target: { kind: "commit", sha: "a4e2c19000", shortSha: "a4e2c19" },
    });
  });

  it("returns null without falling back when elementFromPoint hits a concrete non-target chrome element", () => {
    const commitRow = makeHost(commitDropTargetAttrs("a4e2c19000", "a4e2c19"));
    const chrome = document.createElement("div");
    document.body.appendChild(chrome);

    mockElementFromPoint(() => chrome);
    expect(resolveBranchDropTargetAtPoint(20, 20, commitRow)).toBeNull();
  });

  it("falls back to fallbackTarget when elementFromPoint returns null, body, or documentElement", () => {
    const commitRow = makeHost(commitDropTargetAttrs("a4e2c19000", "a4e2c19"));

    mockElementFromPoint(() => null);
    expect(resolveBranchDropTargetAtPoint(10, 10, commitRow)?.host).toBe(commitRow);

    mockElementFromPoint(() => document.body);
    expect(resolveBranchDropTargetAtPoint(10, 10, commitRow)?.host).toBe(commitRow);

    mockElementFromPoint(() => document.documentElement);
    expect(resolveBranchDropTargetAtPoint(10, 10, commitRow)?.host).toBe(commitRow);

    expect(resolveBranchDropTargetAtPoint(10, 10, null)).toBeNull();
  });

  it("never falls through from an invalid nested ref pill to its enclosing commit row", () => {
    const commitRow = makeHost(commitDropTargetAttrs("a4e2c19000", "a4e2c19"));
    const selfPill = makeHost(refDropTargetAttrs("feature/token-refresh", BranchKind.Local), commitRow);
    const remotePill = makeHost(refDropTargetAttrs("origin/main", BranchKind.Remote), commitRow);

    mockElementFromPoint(() => selfPill);
    const selfMatch = resolveBranchDropTargetAtPoint(50, 50, commitRow);
    expect(selfMatch?.host).toBe(selfPill);
    expect(
      selfMatch && branchDropAllows({ name: "feature/token-refresh", kind: BranchKind.Local }, selfMatch.target),
    ).toBe(false);

    mockElementFromPoint(() => remotePill);
    const remoteMatch = resolveBranchDropTargetAtPoint(60, 50, commitRow);
    expect(remoteMatch?.host).toBe(remotePill);
    expect(
      remoteMatch && branchDropAllows({ name: "origin/develop", kind: BranchKind.Remote }, remoteMatch.target),
    ).toBe(false);
  });

  it("allows detached worktree drops onto local refs, remote refs, and other commits, but filters out its own HEAD commit", () => {
    const wt = { kind: "worktree" as const, path: "/repo/wt", name: "wt", headOid: "a4e2c19000" };
    expect(branchDropAllows(wt, { kind: "ref", refKind: BranchKind.Local, name: "latest" })).toBe(true);
    expect(branchDropAllows(wt, { kind: "ref", refKind: BranchKind.Remote, name: "origin/latest" })).toBe(true);
    expect(branchDropAllows(wt, { kind: "commit", sha: "deadbeef00", shortSha: "deadbee" })).toBe(true);
    expect(branchDropAllows(wt, { kind: "commit", sha: "a4e2c19000", shortSha: "a4e2c19" })).toBe(false);
  });
});
