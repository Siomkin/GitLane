import type { MouseEvent as ReactMouseEvent } from "react";
import { useTranslation } from "react-i18next";

/** Full-height drag handle for resizing a graph-surface column. */
export function ColumnHandle({
  left,
  onResize,
  ariaLabel,
  title,
}: {
  left: number;
  onResize: (width: number) => void;
  ariaLabel?: string;
  title?: string;
}) {
  const { t } = useTranslation("graph");
  const resolvedAriaLabel = ariaLabel ?? t("rows.resizeGraphAriaLabel");
  const resolvedTitle = title ?? t("rows.resizeGraphTitle");
  const onMouseDown = (e: ReactMouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = left;
    const move = (ev: MouseEvent) => {
      // Use the drag's initial position rather than an incremental delta.
      // The window listener keeps the callback from the mouse-down render, so
      // accumulating against the rendered `left` would repeatedly reset near
      // the starting width after React re-renders.
      onResize(startWidth + ev.clientX - startX);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={resolvedAriaLabel}
      tabIndex={0}
      onMouseDown={onMouseDown}
      onKeyDown={(e) => {
        // Keyboard resize: arrows nudge by 16px (Shift for a coarser 48px step).
        const step = e.shiftKey ? 48 : 16;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          onResize(left - step);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          onResize(left + step);
        }
      }}
      title={resolvedTitle}
      className="group absolute inset-y-0 z-20 w-2.5 cursor-col-resize outline-none focus-visible:bg-[color:var(--accent)]/40"
      style={{ left, transform: "translateX(-50%)" }}
    >
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent group-hover:bg-[color:var(--accent)]/40" />
    </div>
  );
}
