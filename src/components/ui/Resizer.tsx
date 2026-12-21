// A vertical drag target between panels. Reports incremental horizontal movement
// to `onResize`, which the caller maps to a panel width.

import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { ChevronRightIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";

export interface ResizerCollapseAction {
  onClick: () => void;
  label: string;
  direction: "left" | "right";
}

export const Resizer = ({
  onResize,
  overlap = true,
  className,
  collapseAction,
}: {
  onResize: (dx: number) => void;
  overlap?: boolean;
  className?: string;
  collapseAction?: ResizerCollapseAction;
}) => {
  const { t } = useTranslation("common");
  const lastX = useRef(0);
  const [dragging, setDragging] = useState(false);

  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    lastX.current = e.clientX;
    setDragging(true);
    const move = (ev: MouseEvent) => {
      onResize(ev.clientX - lastX.current);
      lastX.current = ev.clientX;
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setDragging(false);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onResize(-16);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onResize(16);
    }
  };

  return (
    <div
      onMouseDown={onMouseDown}
      onKeyDown={onKeyDown}
      role="separator"
      aria-orientation="vertical"
      aria-label={t("ui.resizer.ariaLabel")}
      tabIndex={0}
      title={t("ui.resizer.title")}
      className={cn(
        "group relative z-20 flex cursor-col-resize select-none items-center justify-center outline-none",
        overlap && "-mx-2",
        className,
      )}
    >
      {collapseAction && (
        <button
          type="button"
          aria-label={collapseAction.label}
          title={collapseAction.label}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={collapseAction.onClick}
          className={cn(
            "absolute top-3 left-1/2 z-30 flex h-7 w-[22px] -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border border-black/10 bg-white/95 text-neutral-500 shadow-sm transition-opacity duration-150 delay-0 hover:bg-white hover:text-neutral-800 dark:border-white/10 dark:bg-neutral-800/95 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-neutral-100",
            focusRing,
            dragging
              ? "pointer-events-none opacity-0"
              : "opacity-0 group-hover:opacity-100 group-hover:delay-150 focus-visible:opacity-100 focus-visible:delay-0",
          )}
        >
          <ChevronRightIcon
            className={cn(
              "h-3 w-3 shrink-0",
              collapseAction.direction === "left" && "rotate-180",
            )}
          />
        </button>
      )}
      <span
        className={cn(
          "h-16 max-h-[28%] w-1 rounded-full bg-neutral-400/40 opacity-0 shadow-sm transition-[background-color,opacity,transform] duration-150 dark:bg-neutral-500/45",
          "group-hover:opacity-100 group-focus-visible:opacity-100",
          dragging && "scale-y-110 bg-[color:var(--accent)]/70 opacity-100 dark:bg-[color:var(--accent)]/75",
        )}
      />
    </div>
  );
};
