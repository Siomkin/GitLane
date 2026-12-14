// Imperative DOM feedback controller for pointer-driven branch drags (#745).
//
// Owns three pieces of live drag feedback with zero React re-renders:
// 1. `data-branch-drag-source="true"` on the source pill/row while active;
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
  DROP_TARGET_ACTIVE_ATTR,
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
  "branch-drag-ghost-target min-w-0 shrink max-w-[min(170px,45vw)] truncate rounded-[5px] bg-[var(--accent-soft)] px-1.5 py-px font-semibold text-[var(--accent)] data-[target-kind=commit]:font-mono data-[target-kind=commit]:text-[11px]";

const GHOST_OFFSET_X = 14;
const GHOST_OFFSET_Y = 14;
const VIEWPORT_PADDING = 12;

export interface BranchDragFeedback {
  mount(x: number, y: number): void;
  update(x: number, y: number, activeMatch: BranchDropTargetMatch | null): void;
  destroy(): void;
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

/** Create an imperative drag-feedback controller bound to one drag gesture. */
export function createBranchDragFeedback(
  source: BranchDragRef,
  sourceEl: Element | null,
): BranchDragFeedback {
  let mounted = false;
  let destroyed = false;
  let activeHost: Element | null = null;
  let ghost: HTMLDivElement | null = null;
  let destEl: HTMLSpanElement | null = null;
  let targetEl: HTMLSpanElement | null = null;
  let lastTargetKey: string | null = null;

  const positionGhost = (x: number, y: number) => {
    if (!ghost) return;
    const rect = ghost.getBoundingClientRect();
    const width = rect.width || ghost.offsetWidth || 0;
    const height = rect.height || ghost.offsetHeight || 0;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = x + GHOST_OFFSET_X;
    let top = y + GHOST_OFFSET_Y;
    if (vw > 0) {
      const maxLeft = Math.max(VIEWPORT_PADDING, vw - width - VIEWPORT_PADDING);
      left = Math.min(Math.max(VIEWPORT_PADDING, left), maxLeft);
    }
    if (vh > 0) {
      const maxTop = Math.max(VIEWPORT_PADDING, vh - height - VIEWPORT_PADDING);
      top = Math.min(Math.max(VIEWPORT_PADDING, top), maxTop);
    }
    ghost.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  };

  return {
    mount(x: number, y: number) {
      if (destroyed || mounted) return;
      mounted = true;

      sourceEl?.setAttribute(DRAG_SOURCE_ATTR, "true");

      const root = document.createElement("div");
      root.className = GHOST_ROOT_CLASS;
      root.setAttribute("aria-hidden", "true");
      root.setAttribute("data-source-kind", source.kind);

      const sourceSpan = document.createElement("span");
      sourceSpan.className = GHOST_SOURCE_CLASS;
      sourceSpan.textContent = source.name;
      root.appendChild(sourceSpan);

      const destSpan = document.createElement("span");
      destSpan.className = GHOST_DEST_CLASS;

      const arrowSpan = document.createElement("span");
      arrowSpan.className = GHOST_ARROW_CLASS;
      arrowSpan.textContent = " → ";

      const targetSpan = document.createElement("span");
      targetSpan.className = GHOST_TARGET_CLASS;

      destSpan.appendChild(arrowSpan);
      destSpan.appendChild(targetSpan);

      const container = document.querySelector(".gp-root") ?? document.body;
      container.appendChild(root);

      ghost = root;
      destEl = destSpan;
      targetEl = targetSpan;
      positionGhost(x, y);
    },

    update(x: number, y: number, activeMatch: BranchDropTargetMatch | null) {
      if (destroyed || !mounted || !ghost || !destEl || !targetEl) return;

      const nextHost = activeMatch?.host ?? null;
      if (activeHost !== nextHost) {
        activeHost?.removeAttribute(DROP_TARGET_ACTIVE_ATTR);
        activeHost = nextHost;
        activeHost?.setAttribute(DROP_TARGET_ACTIVE_ATTR, "true");
      }

      const info = activeMatch ? targetChipInfo(activeMatch.target) : null;
      const nextKey = info?.key ?? null;
      if (nextKey !== lastTargetKey) {
        lastTargetKey = nextKey;
        if (info) {
          targetEl.textContent = info.label;
          targetEl.setAttribute("data-target-kind", info.kind);
          if (!destEl.isConnected) ghost.appendChild(destEl);
        } else {
          destEl.remove();
          targetEl.textContent = "";
          targetEl.removeAttribute("data-target-kind");
        }
      }

      positionGhost(x, y);
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;

      activeHost?.removeAttribute(DROP_TARGET_ACTIVE_ATTR);
      activeHost = null;
      if (mounted) sourceEl?.removeAttribute(DRAG_SOURCE_ATTR);
      ghost?.remove();
      ghost = null;
      destEl = null;
      targetEl = null;
      lastTargetKey = null;
    },
  };
}
