import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { getActiveBranchDrag, subscribeBranchDrag } from "@/hooks/branchPointerDrag";

export const SPRING_LOAD_OPEN_MS = 250;
export const SPRING_LOAD_CLOSE_MS = 220;

/** Drag-specific presentation for `RefOverflowPopover`:
 * - Subscribes solely to `branchPointerDrag` (the single gesture owner) so
 *   drag-origin detection needs no competing pointer listeners or store mirror.
 * - Keeps the popover visible and interactive while a drag started inside it
 *   stays within the popover (allowing hidden-to-hidden branch drops), and
 *   switches to click-through `isPassThrough` once the pointer leaves the
 *   popover (including fast flicks that already exited bounds at threshold).
 * - Spring-loads the popover on branch-drag hover over `+N` (including visible
 *   pills on the same row targeting hidden siblings), keeps an already-open
 *   popover open while dragging a same-row pill, and closes cleanly when the
 *   drag ends. */
export function useOverflowDrag({
  open,
  popupRef,
  anchorRef,
  onOpenChange,
}: {
  open: boolean;
  popupRef: RefObject<HTMLElement | null>;
  anchorRef: RefObject<HTMLElement | null>;
  onOpenChange: (open: boolean) => void;
}) {
  const activeDrag = useSyncExternalStore(subscribeBranchDrag, getActiveBranchDrag);
  const isDragging = activeDrag !== null;

  const originatedHere = Boolean(
    open && activeDrag?.sourceEl && popupRef.current?.contains(activeDrag.sourceEl),
  );
  const originatedInRow = Boolean(
    activeDrag?.sourceEl && !originatedHere && anchorRef.current?.contains(activeDrag.sourceEl),
  );

  const [passedThrough, setPassedThrough] = useState(false);

  const onOpenChangeRef = useRef(onOpenChange);
  const originatedDuringDragRef = useRef(false);
  const originatedInRowDuringDragRef = useRef(false);
  const springLoadedRef = useRef(false);
  const triggerHoveredRef = useRef(false);
  const wasDraggingRef = useRef(isDragging);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  });

  const clearOpenTimer = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);
  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);
  const clearTimers = useCallback(() => {
    clearOpenTimer();
    clearCloseTimer();
  }, [clearCloseTimer, clearOpenTimer]);

  const scheduleSpringOpen = useCallback(() => {
    clearCloseTimer();
    if (open || openTimerRef.current !== null) return;
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      if (getActiveBranchDrag() === null || originatedDuringDragRef.current) return;
      springLoadedRef.current = true;
      onOpenChangeRef.current(true);
    }, SPRING_LOAD_OPEN_MS);
  }, [clearCloseTimer, open]);

  // Track active drags involving this popover and reconcile fast initial pointer
  // movement:
  // - if a drag starting inside the popover already exited its bounds before
  //   crossing the drag threshold, switch to pass-through immediately;
  // - if pointerenter on `+N` preceded the pointermove that crossed the drag
  //   threshold, start the spring-load timer now without waiting for another enter.
  useLayoutEffect(() => {
    if (!activeDrag) return;
    if (open && originatedInRow) {
      originatedInRowDuringDragRef.current = true;
      return;
    }
    if (originatedHere) {
      originatedDuringDragRef.current = true;
      const rect = popupRef.current?.getBoundingClientRect();
      if (
        rect &&
        rect.width > 0 &&
        rect.height > 0 &&
        (activeDrag.x < rect.left ||
          activeDrag.x > rect.right ||
          activeDrag.y < rect.top ||
          activeDrag.y > rect.bottom)
      ) {
        setPassedThrough(true);
      }
      return;
    }
    if (triggerHoveredRef.current && !originatedDuringDragRef.current) {
      scheduleSpringOpen();
    }
  }, [activeDrag, open, originatedHere, originatedInRow, popupRef, scheduleSpringOpen]);

  useEffect(() => clearTimers, [clearTimers]);

  // Synchronize external drag-end transitions: clear pending spring timers,
  // reset pass-through mode, and close popovers involved in the finished drag.
  useEffect(() => {
    const wasDragging = wasDraggingRef.current;
    wasDraggingRef.current = isDragging;
    if (!wasDragging || isDragging) return;
    clearTimers();
    setPassedThrough(false);
    if (
      originatedDuringDragRef.current ||
      originatedInRowDuringDragRef.current ||
      springLoadedRef.current
    ) {
      originatedDuringDragRef.current = false;
      originatedInRowDuringDragRef.current = false;
      springLoadedRef.current = false;
      onOpenChangeRef.current(false);
    }
  }, [clearTimers, isDragging]);

  const scheduleSpringClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      if (!springLoadedRef.current) return;
      springLoadedRef.current = false;
      onOpenChangeRef.current(false);
    }, SPRING_LOAD_CLOSE_MS);
  };

  const onTriggerPointerEnter = () => {
    triggerHoveredRef.current = true;
    if (!isDragging || originatedHere || originatedDuringDragRef.current) return;
    scheduleSpringOpen();
  };

  const onTriggerPointerLeave = () => {
    triggerHoveredRef.current = false;
    clearOpenTimer();
    if (springLoadedRef.current && open) scheduleSpringClose();
  };

  const onContentPointerEnter = () => {
    if (springLoadedRef.current) clearCloseTimer();
  };

  const onContentPointerLeave = () => {
    if (originatedHere) {
      setPassedThrough(true);
      return;
    }
    if (springLoadedRef.current && isDragging) scheduleSpringClose();
  };

  const onPopoverClose = () => {
    clearTimers();
    springLoadedRef.current = false;
    originatedDuringDragRef.current = false;
    originatedInRowDuringDragRef.current = false;
    setPassedThrough(false);
  };

  return {
    isPassThrough: open && originatedHere && passedThrough,
    onTriggerPointerEnter,
    onTriggerPointerLeave,
    onContentPointerEnter,
    onContentPointerLeave,
    onPopoverClose,
  };
}
