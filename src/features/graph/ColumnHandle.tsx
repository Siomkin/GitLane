import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { columnWidthLimits, useColumnDrag, type GraphColumnLayout } from "./columns";

/** Full-height drag handle for resizing a graph-surface column. */
export function ColumnHandle({
  layout,
  columnId,
  surfaceRef,
  onResize,
  ariaLabel,
  title,
}: {
  layout: GraphColumnLayout;
  columnId: "graph" | "branchTag";
  surfaceRef: RefObject<HTMLElement | null>;
  onResize: (width: number) => void;
  ariaLabel?: string;
  title?: string;
}) {
  const { t } = useTranslation("graph");
  const resolvedAriaLabel = ariaLabel ?? t("rows.resizeGraphAriaLabel");
  const resolvedTitle = title ?? t("rows.resizeGraphTitle");
  const width = columnId === "graph" ? layout.graphColW : layout.branchOffset;
  const { branchTag, graph } = layout.cssWidths;
  const left = columnId === "graph" ? `calc(${branchTag} + ${graph})` : branchTag;
  const { min, max } = columnWidthLimits(columnId);
  const { onPointerDown } = useColumnDrag({
    surfaceRef,
    columnId,
    startWidth: width,
    minSurfaceWidth: layout.contentWidth,
    direction: 1,
    onCommit: onResize,
  });
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={resolvedAriaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={(e) => {
        // Keyboard resize: arrows nudge by 16px (Shift for a coarser 48px step).
        const step = e.shiftKey ? 48 : 16;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          onResize(width - step);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          onResize(width + step);
        }
      }}
      title={resolvedTitle}
      className="group absolute inset-y-0 z-20 w-2.5 touch-none cursor-col-resize outline-none focus-visible:bg-[color:var(--accent)]/40"
      style={{ left, transform: "translateX(-50%)" }}
    >
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent group-hover:bg-[color:var(--accent)]/40" />
    </div>
  );
}
