// Imperative DOM feedback controller for pointer-driven branch drags (#745).
//
// Owns three pieces of live drag feedback with zero React re-renders:
// 1. `data-branch-drag-source="true"` on the source pill/row while active
//    (reapplied automatically if the originating virtualized surface unmounts
//    and remounts the source row mid-drag);
// 2. single-host `data-branch-drop-active="true"` toggling on the currently
//    hovered valid drop target;
// 3. a non-interactive floating ghost pill mounted inside `.gp-root` (falling
//    back to `document.body`) that follows the pointer and shows `source → target`
//    when over a valid target.
//
// CSP-safe: static styling uses Tailwind v4 utility classes compiled into the
// app stylesheet; JS writes only `style.transform` (`style-src-attr`).

import type { BranchDragRef } from "@/lib/graphActions";
import {
  DRAG_SOURCE_ATTR,
  DRAG_SURFACE_ATTR,
  DROP_TARGET_ACTIVE_ATTR,
  DROP_TARGET_ATTR,
  type BranchDropDescriptor,
  type BranchDropTargetMatch,
} from "@/lib/branchDragTargets";

export const BRANCH_DRAG_GHOST_CLASS = "branch-drag-ghost";

const GHOST_ROOT_CLASS =
  `${BRANCH_DRAG_GHOST_CLASS} fixed top-0 left-0 z-[9999] pointer-events-none select-none inline-flex items-center gap-1.5 max-w-[min(360px,calc(100vw-24px))] rounded-lg border border-[color:var(--accent)]/50 dark:border-[color:var(--accent)]/55 bg-[var(--bg)] dark:bg-[var(--elev)] px-2.5 py-[5px] text-xs font-medium leading-[1.25] text-[var(--textBright)] shadow-[var(--shadow-pop)] will-change-transform`;
const GHOST_SOURCE_CLASS = "branch-drag-ghost-source min-w-0 shrink truncate";
const GHOST_DEST_CLASS = "branch-drag-ghost-dest inline-flex min-w-0 shrink items-center gap-1.5";
const GHOST_ARROW_CLASS = "branch-drag-ghost-arrow shrink-0 font-semibold text-[var(--accent)]";
const GHOST_TARGET_CLASS =
  "branch-drag-ghost-target min-w-0 shrink max-w-[min(170px,45vw)] truncate rounded-[5px] bg-[var(--accent-soft)] px-1.5 py-px font-semibold text-[var(--accent)] data-[target-kind=commit]:shrink-0 data-[target-kind=commit]:font-mono data-[target-kind=commit]:text-[11px]";

const GHOST_OFFSET_X = 14;
const GHOST_OFFSET_Y = 14;
const VIEWPORT_PADDING = 12;

export interface BranchDragFeedback {
  mount(x: number, y: number, activeMatch?: BranchDropTargetMatch | null): void;
  update(x: number, y: number, activeMatch: BranchDropTargetMatch | null): void;
  syncSource(): void;
  destroy(): void;
}

interface MountedFeedback {
  ghost: HTMLDivElement;
  destination: HTMLSpanElement;
  target: HTMLSpanElement;
  sourceEl: Element | null;
  sourceSurface: Element | null;
  activeHost: Element | null;
  targetKey: string | null;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
}

function targetChipInfo(target: BranchDropDescriptor): { key: string; label: string; kind: "commit" | "ref" } {
  if (target.kind === "commit") {
    return {
      key: `commit:${target.sha}:${target.shortSha}`,
      label: target.shortSha,
      kind: "commit",
    };
  }
  return {
    key: `ref:${target.refKind}:${target.name}`,
    label: target.name,
    kind: "ref",
  };
}

/** Locate a remounted drag source inside its originating virtualized surface
 * without interpolating arbitrary ref names into a CSS selector. */
function findSourceInSurface(surface: Element, source: BranchDragRef): Element | null {
  const candidates = surface.querySelectorAll(`[${DROP_TARGET_ATTR}="ref"]`);
  for (const el of candidates) {
    if (
      el.getAttribute("data-target-ref-kind") === source.kind &&
      el.getAttribute("data-target-name") === source.name
    ) {
      return el;
    }
  }
  return null;
}

/** Create an imperative drag-feedback controller bound to one drag gesture. */
export function createBranchDragFeedback(
  source: BranchDragRef,
  sourceEl: Element | null,
): BranchDragFeedback {
  const sourceSurface = sourceEl?.closest(`[${DRAG_SURFACE_ATTR}]`) ?? null;
  let mounted: MountedFeedback | null = null;
  let destroyed = false;

  const syncSource = (state: MountedFeedback) => {
    if (state.sourceEl?.isConnected) return;
    if (!state.sourceSurface || !state.sourceSurface.isConnected) return;
    const remounted = findSourceInSurface(state.sourceSurface, source);
    if (!remounted) return;
    state.sourceEl = remounted;
    remounted.setAttribute(DRAG_SOURCE_ATTR, "true");
  };

  const measureGhost = (state: MountedFeedback) => {
    const rect = state.ghost.getBoundingClientRect();
    state.width = rect.width || state.ghost.offsetWidth || 0;
    state.height = rect.height || state.ghost.offsetHeight || 0;
    state.viewportWidth = window.innerWidth;
    state.viewportHeight = window.innerHeight;
  };

  const applyTarget = (state: MountedFeedback, activeMatch: BranchDropTargetMatch | null): boolean => {
    const nextHost = activeMatch?.host ?? null;
    if (state.activeHost !== nextHost) {
      state.activeHost?.removeAttribute(DROP_TARGET_ACTIVE_ATTR);
      state.activeHost = nextHost;
      state.activeHost?.setAttribute(DROP_TARGET_ACTIVE_ATTR, "true");
    }

    const info = activeMatch ? targetChipInfo(activeMatch.target) : null;
    const nextKey = info?.key ?? null;
    if (nextKey === state.targetKey) return false;

    state.targetKey = nextKey;
    if (info) {
      state.target.textContent = info.label;
      state.target.setAttribute("data-target-kind", info.kind);
      if (!state.destination.isConnected) state.ghost.appendChild(state.destination);
    } else {
      state.destination.remove();
      state.target.textContent = "";
      state.target.removeAttribute("data-target-kind");
    }
    return true;
  };

  const positionGhost = (state: MountedFeedback, x: number, y: number, forceMeasure: boolean) => {
    if (
      forceMeasure ||
      state.width === 0 ||
      state.height === 0 ||
      state.viewportWidth !== window.innerWidth ||
      state.viewportHeight !== window.innerHeight
    ) {
      measureGhost(state);
    }

    let left = x + GHOST_OFFSET_X;
    let top = y + GHOST_OFFSET_Y;
    if (state.viewportWidth > 0) {
      const maxLeft = Math.max(VIEWPORT_PADDING, state.viewportWidth - state.width - VIEWPORT_PADDING);
      left = Math.min(Math.max(VIEWPORT_PADDING, left), maxLeft);
    }
    if (state.viewportHeight > 0) {
      const maxTop = Math.max(VIEWPORT_PADDING, state.viewportHeight - state.height - VIEWPORT_PADDING);
      top = Math.min(Math.max(VIEWPORT_PADDING, top), maxTop);
    }
    state.ghost.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  };

  return {
    mount(x: number, y: number, activeMatch: BranchDropTargetMatch | null = null) {
      if (destroyed || mounted) return;

      const ghost = document.createElement("div");
      ghost.className = GHOST_ROOT_CLASS;
      ghost.setAttribute("aria-hidden", "true");
      ghost.setAttribute("data-source-kind", source.kind);

      const sourceSpan = document.createElement("span");
      sourceSpan.className = GHOST_SOURCE_CLASS;
      sourceSpan.textContent = source.name;
      ghost.appendChild(sourceSpan);

      const destination = document.createElement("span");
      destination.className = GHOST_DEST_CLASS;

      const arrow = document.createElement("span");
      arrow.className = GHOST_ARROW_CLASS;
      arrow.textContent = " → ";

      const target = document.createElement("span");
      target.className = GHOST_TARGET_CLASS;

      destination.appendChild(arrow);
      destination.appendChild(target);

      const container = document.querySelector(".gp-root") ?? document.body;
      container.appendChild(ghost);

      const state: MountedFeedback = {
        ghost,
        destination,
        target,
        sourceEl,
        sourceSurface,
        activeHost: null,
        targetKey: null,
        width: 0,
        height: 0,
        viewportWidth: 0,
        viewportHeight: 0,
      };
      mounted = state;

      if (sourceEl?.isConnected) {
        sourceEl.setAttribute(DRAG_SOURCE_ATTR, "true");
      } else {
        syncSource(state);
      }

      applyTarget(state, activeMatch);
      positionGhost(state, x, y, true);
    },

    update(x: number, y: number, activeMatch: BranchDropTargetMatch | null) {
      if (!mounted) return;
      const contentChanged = applyTarget(mounted, activeMatch);
      positionGhost(mounted, x, y, contentChanged);
    },

    syncSource() {
      if (!mounted) return;
      syncSource(mounted);
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (!mounted) return;

      mounted.activeHost?.removeAttribute(DROP_TARGET_ACTIVE_ATTR);
      mounted.sourceEl?.removeAttribute(DRAG_SOURCE_ATTR);
      mounted.ghost.remove();
      mounted = null;
    },
  };
}
