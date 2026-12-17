// Drop-target vocabulary for the pointer-driven branch drag (issue #717).
//
// Enabling Tauri's native file drag (`dragDropEnabled: true`, needed to
// receive Finder/Explorer folder drops) disables HTML5 drag-and-drop inside
// the webview on Windows/Linux, so the branch drag onto graph nodes and ref
// rows moved off `dataTransfer` events onto a pointer-gesture controller
// (`hooks/branchPointerDrag`). Targets no longer implement drop handlers —
// they declare themselves with these data attributes, and the controller
// hit-tests the element under the pointer with `closest()` at release time.
// That keeps every target a passive declarative element (no drag-time
// re-renders, matching the old event-time `useUi.getState()` reads).

import { BranchKind } from "@/lib/api";
import { GraphTargetKind, type BranchDragRef, type GraphDropTarget } from "@/lib/graphActions";

/** The marker attribute naming a drop target; the value names the shape. */
export const DROP_TARGET_ATTR = "data-branch-drop-target";

/** Applied to the single valid drop target currently hovered during a drag. */
export const DROP_TARGET_ACTIVE_ATTR = "data-branch-drop-active";

/** Applied to the drag source element while a pointer drag is live. */
export const DRAG_SOURCE_ATTR = "data-branch-drag-source";

/** Marks a persistent virtualized scroll surface (graph or branch navigator)
 * so drag DOM observation and source remount recovery stay scoped to it. */
export const DRAG_SURFACE_ATTR = "data-branch-drag-surface";

/** Data attributes for a persistent virtualized drag surface container. */
export function dragSurfaceAttrs(surface: "graph" | "navigator") {
  return { [DRAG_SURFACE_ATTR]: surface };
}

/** What a drop target is: a branch ref row/pill (local or remote-tracking) or
 * a bare commit node. Same vocabulary as the action menu's `GraphDropTarget`,
 * plus the raw source-vs-target policy input. */
export type BranchDropDescriptor =
  | { kind: "ref"; refKind: BranchKind; name: string }
  | { kind: "commit"; sha: string; shortSha: string };

/** Matched drop-target host element alongside its decoded descriptor. */
export interface BranchDropTargetMatch {
  host: Element;
  target: BranchDropDescriptor;
}

/** Data attributes for a ref drop target (a ref pill or a navigator row). */
export function refDropTargetAttrs(name: string, refKind: BranchKind) {
  return {
    [DROP_TARGET_ATTR]: "ref",
    "data-target-ref-kind": refKind,
    "data-target-name": name,
  };
}

/** Data attributes for a commit-node drop target. */
export function commitDropTargetAttrs(sha: string, shortSha: string) {
  return {
    [DROP_TARGET_ATTR]: "commit",
    "data-target-sha": sha,
    "data-target-short-sha": shortSha,
  };
}

/** The innermost drop target host and descriptor containing `element` (the
 * element itself may be one), or null when the pointer is over nothing
 * droppable. Nested targets resolve to the descendant — a drop on a ref pill
 * inside a commit row belongs to the pill, which is what the old pill
 * `stopPropagation` achieved. */
export function findBranchDropTargetMatch(element: Element | null): BranchDropTargetMatch | null {
  const host = element?.closest(`[${DROP_TARGET_ATTR}]`);
  if (!host) return null;
  const target = decodeBranchDropTarget(host);
  return target ? { host, target } : null;
}

/** Resolve the drop target visually under viewport coordinates `(x, y)` using
 * `document.elementFromPoint`, falling back to `fallbackTarget` only when
 * `elementFromPoint` is unavailable or returns a root/null hit (e.g. synthetic
 * DOM tests with zero layout geometry). Shared across `pointermove`, scroll
 * re-evaluation, and `pointerup` so the live feedback and release destination
 * always agree even under implicit pointer capture. */
export function resolveBranchDropTargetAtPoint(
  x: number,
  y: number,
  fallbackTarget: EventTarget | null = null,
): BranchDropTargetMatch | null {
  const pointEl =
    typeof document !== "undefined" && typeof document.elementFromPoint === "function"
      ? document.elementFromPoint(x, y)
      : null;
  if (pointEl) {
    const match = findBranchDropTargetMatch(pointEl);
    if (match) return match;
    // A concrete non-root/non-body element hit by elementFromPoint is
    // authoritative (e.g. empty chrome) — never fall back to a
    // pointer-captured event.target.
    if (pointEl !== document.documentElement && pointEl !== document.body) {
      return null;
    }
  }
  return fallbackTarget instanceof Element ? findBranchDropTargetMatch(fallbackTarget) : null;
}

/** Decode one target host element's attributes into a descriptor. Malformed
 * attribute sets decode to null (treated as "not a target") rather than
 * guessing. */
export function decodeBranchDropTarget(host: Element): BranchDropDescriptor | null {
  const shape = host.getAttribute(DROP_TARGET_ATTR);
  if (shape === "ref") {
    const refKind = host.getAttribute("data-target-ref-kind");
    const name = host.getAttribute("data-target-name");
    if ((refKind === BranchKind.Local || refKind === BranchKind.Remote) && name) {
      return { kind: "ref", refKind, name };
    }
    return null;
  }
  if (shape === "commit") {
    const sha = host.getAttribute("data-target-sha");
    const shortSha = host.getAttribute("data-target-short-sha");
    if (sha && shortSha) return { kind: "commit", sha, shortSha };
  }
  return null;
}

/** Who may receive whom — the exact policy the HTML5 handlers encoded:
 * dropping a ref onto itself is inert; a local ref target receives any other
 * ref; a remote-tracking target (read-only) only a dragged local branch or
 * detached worktree; a commit node (read-only) only a dragged local branch or
 * a detached worktree whose HEAD is not already that commit. */
export function branchDropAllows(source: BranchDragRef, target: BranchDropDescriptor): boolean {
  if (source.kind === "worktree") {
    if (target.kind === "commit") return target.sha !== source.headOid;
    return true;
  }
  if (target.kind === "ref") {
    if (target.name === source.name && target.refKind === source.kind) return false;
    if (target.refKind === BranchKind.Local) return true;
    return source.kind === BranchKind.Local;
  }
  return source.kind === BranchKind.Local;
}

/** The action-menu drop payload for an allowed drop. */
export function branchDropMenuTarget(target: BranchDropDescriptor): GraphDropTarget {
  if (target.kind === "ref") return { kind: target.refKind, name: target.name };
  return { kind: GraphTargetKind.Commit, sha: target.sha, shortSha: target.shortSha };
}
