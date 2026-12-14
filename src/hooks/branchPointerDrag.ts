// The pointer-gesture drag controller for branch refs (issue #717).
//
// Tauri's native file drag (`dragDropEnabled: true`) is what makes
// Finder/Explorer folder drops visible to the window, but it disables HTML5
// drag-and-drop inside the webview on Windows/Linux. The branch drag therefore
// moved off `dataTransfer` events onto this controller: the drag source arms
// it from a `pointerdown`, and while the gesture is live the controller
// hit-tests the element under the pointer for a `[data-branch-drop-target]`
// host (see `lib/branchDragTargets`) at release time, opening the same action
// menu the HTML5 handlers used to open.
//
// The gesture protocol mirrors what the browser did for free:
// - a press that moves less than the threshold stays a click (the element's
//   own onClick still fires; no drag state is ever written);
// - crossing the threshold writes `draggingFrom`, adds the body-drag class (no
//   text selection, move cursor), dims the drag source in place, and mounts the
//   floating drag ghost while toggling `data-branch-drop-active="true"` on the
//   single hovered valid target (zero React re-renders);
// - releasing over a valid target opens the action menu at the pointer (the
//   store clears the drag itself); releasing anywhere else — Escape, window
//   blur, pointercancel — clears it;
// - the synthetic click a real drag leaves behind is swallowed, since a
//   pointer gesture unlike HTML5 drag would otherwise also click.

import type { PointerEvent as ReactPointerEvent } from "react";
import { useRepo } from "@/store/repo";
import { MenuKind, useUi } from "@/store/ui";
import type { BranchDragRef } from "@/lib/graphActions";
import {
  DRAG_SURFACE_ATTR,
  branchDropAllows,
  branchDropMenuTarget,
  resolveBranchDropTargetAtPoint,
} from "@/lib/branchDragTargets";
import { createBranchDragFeedback } from "./branchDragFeedback";

/** Pointer movement past this many pixels turns a press into a drag; below it
 * the gesture stays a click. */
export const BRANCH_DRAG_THRESHOLD_PX = 6;

/** Set on `<body>` while a pointer drag is live — kills text selection and
 * shows the move cursor, matching what the browser did for HTML5 drags.
 * Defined in App.css. */
export const BRANCH_DRAG_BODY_CLASS = "branch-pointer-drag-active";

interface BeginArgs {
  source: BranchDragRef;
  /** The pointerdown that starts the gesture (React synthetic pointer event —
   * only its coordinates/button/stopPropagation are read, synchronously). */
  event: ReactPointerEvent<HTMLElement>;
  /** Matches the old HTML5 contract: keep the drag from bubbling past the
   * source element (ref pills nested in droppable commit rows). */
  stopPropagation?: boolean;
}

/** Only one pointer drag may be armed at a time; starting a new gesture aborts
 * any previous one cleanly instead of leaking duplicate window listeners. */
let activeAbort: (() => void) | null = null;

/** Arm a drag gesture from a drag source's `onPointerDown`. Registers
 * window-level listeners for the gesture's lifetime; all of them are removed
 * on release, cancel, or Escape. */
export function beginBranchPointerDrag({ source, event, stopPropagation }: BeginArgs): void {
  if (event.button !== 0) return;
  if (stopPropagation) event.stopPropagation();
  activeAbort?.();
  const startX = event.clientX;
  const startY = event.clientY;
  const pointerId = event.pointerId;
  const sourceEl = event.currentTarget instanceof Element ? event.currentTarget : null;
  const feedback = createBranchDragFeedback(source, sourceEl);
  // Bind the gesture to the repository active at pointerdown so switching tabs
  // mid-drag (e.g. via keyboard shortcut) can never apply repo A's branch onto
  // a target in repo B.
  const startRepoPath = useRepo.getState().summary?.path ?? null;
  let started = false;
  let ended = false;
  let lastX = startX;
  let lastY = startY;
  let refreshRafId: number | null = null;
  let sourceSyncPending = false;
  let surfaceObserver: MutationObserver | null = null;

  const repoSwitched = () => (useRepo.getState().summary?.path ?? null) !== startRepoPath;

  const isForeignPointer = (e: PointerEvent) =>
    pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== pointerId;

  const resolveAllowedMatch = (x: number, y: number, fallbackTarget: EventTarget | null) => {
    const match = resolveBranchDropTargetAtPoint(x, y, fallbackTarget);
    return match && branchDropAllows(source, match.target) ? match : null;
  };

  const scheduleRefresh = () => {
    if (!started || ended || refreshRafId !== null) return;
    refreshRafId = window.requestAnimationFrame(() => {
      refreshRafId = null;
      if (ended || !started) return;
      if (repoSwitched()) {
        abort();
        return;
      }
      if (sourceSyncPending) {
        sourceSyncPending = false;
        feedback.syncSource();
      }
      feedback.update(lastX, lastY, resolveAllowedMatch(lastX, lastY, null));
    });
  };

  const startObservingSurfaces = () => {
    if (typeof MutationObserver !== "function" || surfaceObserver) return;
    const surfaces = document.querySelectorAll(`[${DRAG_SURFACE_ATTR}]`);
    if (surfaces.length === 0) return;
    surfaceObserver = new MutationObserver(() => {
      sourceSyncPending = true;
      scheduleRefresh();
    });
    for (const surface of surfaces) {
      surfaceObserver.observe(surface, { childList: true, subtree: true });
    }
  };

  let unsubRepo: (() => void) | null = null;
  let unsubUi: (() => void) | null = null;

  const cleanup = () => {
    ended = true;
    if (refreshRafId !== null) {
      window.cancelAnimationFrame(refreshRafId);
      refreshRafId = null;
    }
    sourceSyncPending = false;
    surfaceObserver?.disconnect();
    surfaceObserver = null;
    feedback.destroy();
    unsubRepo?.();
    unsubRepo = null;
    unsubUi?.();
    unsubUi = null;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("blur", abort);
    document.body.classList.remove(BRANCH_DRAG_BODY_CLASS);
    if (activeAbort === abort) activeAbort = null;
  };

  /** End the gesture without a drop (Escape / blur / pointercancel / repo switch). */
  const abort = () => {
    if (ended) return;
    const wasStarted = started;
    cleanup();
    if (wasStarted) useUi.getState().clearDrag();
  };

  /** A real drag suppresses the click the browser synthesizes after pointerup;
   * a press that never crossed the threshold is left alone to click. The
   * swallow dies three ways: it fires once (its purpose), the next pointerdown
   * begins (a click only ever follows its own gesture's pointerdown, so an
   * un-consumed swallow is stale), or the zero timeout — the browser fires the
   * click synchronously with the release, always ahead of timers. */
  const suppressClick = () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const removeSwallow = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      window.removeEventListener("click", swallow, { capture: true });
      window.removeEventListener("pointerdown", removeSwallow, { capture: true });
    };
    const swallow = (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
      removeSwallow();
    };
    window.addEventListener("click", swallow, { capture: true });
    window.addEventListener("pointerdown", removeSwallow, { capture: true });
    timer = setTimeout(removeSwallow, 0);
  };

  const onMove = (e: PointerEvent) => {
    if (isForeignPointer(e)) return;
    if (repoSwitched()) {
      abort();
      return;
    }
    lastX = e.clientX;
    lastY = e.clientY;
    if (!started) {
      if (Math.hypot(lastX - startX, lastY - startY) < BRANCH_DRAG_THRESHOLD_PX) return;
      started = true;
      useUi.getState().startDrag(source);
      document.body.classList.add(BRANCH_DRAG_BODY_CLASS);
      startObservingSurfaces();
      feedback.mount(lastX, lastY, resolveAllowedMatch(lastX, lastY, e.target));
    } else {
      feedback.update(lastX, lastY, resolveAllowedMatch(lastX, lastY, e.target));
    }
    // Keep the in-flight gesture from selecting text or scrolling the page.
    e.preventDefault();
  };

  // Capture-phase scroll listener catches scrolling inside virtualized lists
  // (HistoryWorkspace, BranchNavigator). Combined with `surfaceObserver`, this
  // handles both same-frame updates and deferred `useFlushSync: false` React
  // commits after the initial animation frame.
  const onScroll = () => {
    scheduleRefresh();
  };

  const onUp = (e: PointerEvent) => {
    if (isForeignPointer(e)) return;
    if (repoSwitched()) {
      abort();
      return;
    }
    const wasStarted = started;
    const allowed = wasStarted ? resolveAllowedMatch(e.clientX, e.clientY, e.target) : null;
    cleanup();
    if (!wasStarted) return;
    suppressClick();
    if (allowed) {
      // `openMenu` clears `draggingFrom` in the same store write — no
      // additional clearDrag, exactly like the HTML5 onDrop did.
      useUi.getState().openMenu({
        kind: MenuKind.Action,
        state: {
          x: e.clientX,
          y: e.clientY,
          from: source,
          to: branchDropMenuTarget(allowed.target),
        },
      });
    } else {
      useUi.getState().clearDrag();
    }
  };

  const onCancel = (e: PointerEvent) => {
    if (isForeignPointer(e)) return;
    abort();
  };

  // Capture phase on `window` runs before `useDismiss`'s capture-phase Escape
  // listener on `document`, so pressing Escape while dragging from
  // `BranchNavigator` cancels only the drag instead of closing the popover
  // and stranding `draggingFrom` + the body drag class.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    if (started) {
      e.stopPropagation();
      e.preventDefault();
    }
    abort();
  };

  activeAbort = abort;
  unsubRepo = useRepo.subscribe(() => {
    if (repoSwitched()) abort();
  });
  unsubUi = useUi.subscribe((state, prev) => {
    if (started && prev.draggingFrom !== null && state.draggingFrom === null) abort();
  });
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("scroll", onScroll, true);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("blur", abort);
}
