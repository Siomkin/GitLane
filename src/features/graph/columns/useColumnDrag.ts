import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import {
  GRAPH_COL_WIDTH_LIMITS,
  GRAPH_COLUMN_WIDTH_LIMITS,
  GraphColumnId,
  type ResizableGraphColumnId,
} from "@/store/ui";

export type DraggableGraphColumnId = ResizableGraphColumnId | typeof GraphColumnId.Graph;

export const COLUMN_CSS_VAR: Record<DraggableGraphColumnId, `--gl-col-${string}`> = {
  branchTag: "--gl-col-branchTag",
  graph: "--gl-col-graph",
  author: "--gl-col-author",
  date: "--gl-col-date",
  sha: "--gl-col-sha",
};

export const MIN_SURFACE_WIDTH_CSS_VAR = "--gl-min-surface-w";

const MIN_SURFACE_WIDTH_FLOOR = 240;

export function columnWidthCssValue(id: DraggableGraphColumnId, committedPx: number): string {
  return `var(${COLUMN_CSS_VAR[id]}, ${committedPx}px)`;
}

export function minSurfaceWidthCssValue(committedPx: number): string {
  return `var(${MIN_SURFACE_WIDTH_CSS_VAR}, ${committedPx}px)`;
}

export function columnWidthLimits(id: DraggableGraphColumnId): { min: number; max: number } {
  return id === GraphColumnId.Graph ? GRAPH_COL_WIDTH_LIMITS : GRAPH_COLUMN_WIDTH_LIMITS[id];
}

function clampWidth(min: number, max: number, value: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export interface ColumnDragOptions {
  /** Ancestor container where `--gl-col-*` and `--gl-min-surface-w` are updated during drag. */
  surfaceRef?: RefObject<HTMLElement | null>;
  /** Column being resized. */
  columnId: DraggableGraphColumnId;
  /** Committed column width (px) at drag start. */
  startWidth: number;
  /** +1 when dragging right grows the column; -1 when dragging left grows it. */
  direction: 1 | -1;
  /** Sum of column widths before applying the surface floor (px) so horizontal scroll stays locked in sync during drag. */
  minSurfaceWidth?: number;
  /** Invoked once on pointer release with the final clamped width (px). */
  onCommit: (width: number) => void;
}

/** Smooth pointer-capture column resize drag: previews width via CSS custom
 * properties throttled to `requestAnimationFrame` (zero store writes or React
 * row re-renders per pixel), commits once on `pointerup`, and cancels cleanly
 * on `Escape` or `pointercancel`. */
export function useColumnDrag({
  surfaceRef,
  columnId,
  startWidth,
  direction,
  minSurfaceWidth,
  onCommit,
}: ColumnDragOptions): {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
} {
  const activeCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      activeCleanupRef.current?.();
    };
  }, []);

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    // Clean up any stale session before starting a new drag.
    activeCleanupRef.current?.();

    const target = e.currentTarget;
    const pointerId = e.pointerId;
    if (typeof target.setPointerCapture === "function") {
      try {
        target.setPointerCapture(pointerId);
      } catch {
        // Synthetic pointer events in tests or detached nodes may throw.
      }
    }

    const cssVar = COLUMN_CSS_VAR[columnId];
    const { min, max } = columnWidthLimits(columnId);
    const startX = e.clientX;
    let currentWidth = clampWidth(min, max, startWidth);
    let moved = false;
    let rafId: number | null = null;
    let finished = false;

    const applyPreview = () => {
      rafId = null;
      const surface = surfaceRef?.current;
      if (!surface) return;
      surface.style.setProperty(cssVar, `${currentWidth}px`);
      if (minSurfaceWidth !== undefined) {
        const delta = currentWidth - startWidth;
        const nextMinSurface = Math.max(MIN_SURFACE_WIDTH_FLOOR, Math.round(minSurfaceWidth + delta));
        surface.style.setProperty(MIN_SURFACE_WIDTH_CSS_VAR, `${nextMinSurface}px`);
      }
    };

    const cleanup = () => {
      if (finished) return;
      finished = true;
      activeCleanupRef.current = null;

      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }

      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onKeyDown, true);

      if (typeof target.releasePointerCapture === "function") {
        try {
          target.releasePointerCapture(pointerId);
        } catch {
          // Ignore if capture was never acquired or already released.
        }
      }

      document.body.style.cursor = "";
      document.body.style.userSelect = "";

      const surface = surfaceRef?.current;
      if (surface) {
        surface.style.removeProperty(cssVar);
        surface.style.removeProperty(MIN_SURFACE_WIDTH_CSS_VAR);
      }
    };

    const widthAt = (x: number) => clampWidth(min, max, startWidth + (x - startX) * direction);

    const onPointerMove = (ev: PointerEvent) => {
      if (finished || ev.pointerId !== pointerId) return;
      currentWidth = widthAt(ev.clientX);
      moved = true;
      if (rafId === null) {
        rafId = requestAnimationFrame(applyPreview);
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (finished || ev.pointerId !== pointerId) return;
      const finalWidth = widthAt(ev.clientX);
      cleanup();
      if (moved) {
        onCommit(finalWidth);
      }
    };

    const onPointerCancel = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) cleanup();
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      cleanup();
    };

    activeCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown, true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  return { onPointerDown };
}
