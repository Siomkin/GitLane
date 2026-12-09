import type { MouseEvent as ReactMouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import {
  GraphColumnId,
  MenuKind,
  useUi,
  type ResizableGraphColumnId,
} from "@/store/ui";
import { GRAPH_COLUMN_HEADER_HEIGHT, type GraphColumnLayout } from "./columnLayout";

function HeaderResizeHandle({
  side,
  width,
  columnLabel,
  onResize,
}: {
  /** Which edge of the cell the handle sits on. "right" grows with +dx; "left" grows with -dx. */
  side: "left" | "right";
  width: number;
  columnLabel: string;
  onResize: (nextWidth: number) => void;
}) {
  const { t } = useTranslation("graph");
  const direction = side === "right" ? 1 : -1;

  const onMouseDown = (e: ReactMouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = width;
    const move = (ev: MouseEvent) => {
      onResize(startWidth + (ev.clientX - startX) * direction);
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
      aria-label={t("columns.resizeAriaLabel", { column: columnLabel })}
      title={t("columns.resizeTitle", { column: columnLabel })}
      tabIndex={0}
      onMouseDown={onMouseDown}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 32 : 12;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          onResize(width - step * direction);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          onResize(width + step * direction);
        }
      }}
      className={cn(
        "group absolute inset-y-0 z-10 w-2 cursor-col-resize outline-none focus-visible:bg-[color:var(--accent)]/40",
        side === "right" ? "-right-1" : "-left-1",
      )}
    >
      <span className="absolute inset-y-1.5 left-1/2 w-px -translate-x-1/2 bg-black/10 transition-colors group-hover:inset-y-0 group-hover:w-[2px] group-hover:bg-[color:var(--accent)]/60 dark:bg-white/10" />
    </div>
  );
}

/** Compact 28px sticky column header for the commit history list. Auto-reveals
 * only when the user customizes columns away from the default 3-column preset. */
export function GraphColumnHeader({
  layout,
  onResizeGraph,
  onResizeColumn,
}: {
  layout: GraphColumnLayout;
  onResizeGraph: (width: number) => void;
  onResizeColumn: (id: ResizableGraphColumnId, width: number) => void;
}) {
  const { t } = useTranslation("graph");
  const openMenu = useUi((s) => s.openMenu);

  if (!layout.isCustom) return null;

  const { visibility, widths, graphColW, minSurfaceWidth } = layout;

  return (
    <div
      role="row"
      data-testid="graph-column-header"
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu({ kind: MenuKind.GraphColumns, state: { x: e.clientX, y: e.clientY } });
      }}
      style={{ height: GRAPH_COLUMN_HEADER_HEIGHT, minWidth: minSurfaceWidth }}
      className="sticky top-0 z-30 flex select-none items-center border-b border-black/5 bg-neutral-50/95 text-[10px] font-semibold uppercase tracking-wider text-neutral-400 backdrop-blur-xs dark:border-white/5 dark:bg-neutral-900/90 dark:text-neutral-500"
    >
      {visibility.branchTag && (
        <div
          role="columnheader"
          aria-label={t("columns.headers.branchTag")}
          style={{ width: widths.branchTag }}
          className="relative flex h-full shrink-0 items-center truncate pl-3.5 pr-2"
        >
          <span className="truncate">{t("columns.headers.branchTag")}</span>
          <HeaderResizeHandle
            side="right"
            width={widths.branchTag}
            columnLabel={t("columns.labels.branchTag")}
            onResize={(w) => onResizeColumn(GraphColumnId.BranchTag, w)}
          />
        </div>
      )}

      {visibility.graph && (
        <div
          role="columnheader"
          aria-label={t("columns.headers.graph")}
          style={{ width: graphColW }}
          className="relative flex h-full shrink-0 items-center truncate px-2.5"
        >
          <span className="truncate">{t("columns.headers.graph")}</span>
          <HeaderResizeHandle
            side="right"
            width={graphColW}
            columnLabel={t("columns.labels.graph")}
            onResize={onResizeGraph}
          />
        </div>
      )}

      {visibility.message && (
        <div
          role="columnheader"
          className="flex h-full min-w-0 flex-1 items-center truncate px-3.5"
        >
          <span className="truncate">{t("columns.headers.message")}</span>
        </div>
      )}

      {visibility.author && (
        <div
          role="columnheader"
          aria-label={t("columns.headers.author")}
          style={{ width: widths.author }}
          className="relative flex h-full shrink-0 items-center truncate px-3"
        >
          <HeaderResizeHandle
            side={visibility.message ? "left" : "right"}
            width={widths.author}
            columnLabel={t("columns.labels.author")}
            onResize={(w) => onResizeColumn(GraphColumnId.Author, w)}
          />
          <span className="truncate">{t("columns.headers.author")}</span>
        </div>
      )}

      {visibility.date && (
        <div
          role="columnheader"
          aria-label={t("columns.headers.date")}
          style={{ width: widths.date }}
          className="relative flex h-full shrink-0 items-center justify-end truncate pl-2 pr-4"
        >
          <HeaderResizeHandle
            side={visibility.message ? "left" : "right"}
            width={widths.date}
            columnLabel={t("columns.labels.date")}
            onResize={(w) => onResizeColumn(GraphColumnId.Date, w)}
          />
          <span className="truncate">{t("columns.headers.date")}</span>
        </div>
      )}

      {visibility.sha && (
        <div
          role="columnheader"
          aria-label={t("columns.headers.sha")}
          style={{ width: widths.sha }}
          className="relative flex h-full shrink-0 items-center justify-end truncate pl-2 pr-4"
        >
          <HeaderResizeHandle
            side={visibility.message ? "left" : "right"}
            width={widths.sha}
            columnLabel={t("columns.labels.sha")}
            onResize={(w) => onResizeColumn(GraphColumnId.Sha, w)}
          />
          <span className="truncate">{t("columns.headers.sha")}</span>
        </div>
      )}
    </div>
  );
}
