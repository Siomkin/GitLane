import { columnWidthCssValue, type DraggableGraphColumnId } from "./useColumnDrag";
import {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  GRAPH_COLUMN_ORDER,
  GRAPH_COLUMN_WIDTH_LIMITS,
  GraphColumnId,
  canToggleGraphColumn,
  isDefaultGraphColumns,
  visibleGraphColumnCount,
  type GraphColumnVisibility,
  type GraphColumnWidths,
  type ResizableGraphColumnId,
} from "@/store/ui";

export {
  DEFAULT_GRAPH_COLUMNS,
  DEFAULT_GRAPH_COLUMN_WIDTHS,
  GRAPH_COLUMN_ORDER,
  GRAPH_COLUMN_WIDTH_LIMITS,
  GraphColumnId,
  canToggleGraphColumn,
  isDefaultGraphColumns,
  visibleGraphColumnCount,
  type GraphColumnVisibility,
  type GraphColumnWidths,
  type ResizableGraphColumnId,
};

/** Fixed height (px) of the sticky column header row when revealed. */
export const GRAPH_COLUMN_HEADER_HEIGHT = 28;

/** Effective Date column width (px) when `Show time` is enabled and the user has
 * not customized `widths.date` away from `DEFAULT_GRAPH_COLUMN_WIDTHS.date`. */
export const DEFAULT_DATE_WITH_TIME_WIDTH = GRAPH_COLUMN_WIDTH_LIMITS.date.max;

/** Minimum width reserved for the flexible Commit message column. */
export const MIN_MESSAGE_COL_WIDTH = 240;

export interface GraphColumnLayout {
  visibility: GraphColumnVisibility;
  widths: GraphColumnWidths;
  cssWidths: Record<DraggableGraphColumnId, string>;
  /** Before the minimum surface floor, so preview deltas also work for narrow layouts. */
  contentWidth: number;
  /** True when the active column set differs from the default 3-column preset. */
  isCustom: boolean;
  /** Horizontal offset (px) of the Graph canvas/column — equals branchTag width when shown. */
  branchOffset: number;
  /** Width (px) of the Graph column (0 when Graph is hidden). */
  graphColW: number;
  /** Minimum surface width (px) so rows and sticky header stay aligned under horizontal scroll. */
  minSurfaceWidth: number;
}

export function computeColumnLayout(
  visibility: GraphColumnVisibility,
  widths: GraphColumnWidths,
  graphColW: number,
  dateShowTime = false,
  dateWidthCustomized = false,
): GraphColumnLayout {
  const isCustom = !isDefaultGraphColumns(visibility);
  const effectiveWidths: GraphColumnWidths =
    dateShowTime && !dateWidthCustomized && widths.date === DEFAULT_GRAPH_COLUMN_WIDTHS.date
      ? { ...widths, date: DEFAULT_DATE_WITH_TIME_WIDTH }
      : widths;
  const branchOffset = visibility.branchTag ? effectiveWidths.branchTag : 0;
  const effectiveGraphW = visibility.graph ? graphColW : 0;

  let minSurfaceWidth = branchOffset + effectiveGraphW;
  if (visibility.message) minSurfaceWidth += MIN_MESSAGE_COL_WIDTH;
  if (visibility.author) minSurfaceWidth += effectiveWidths.author;
  if (visibility.date) minSurfaceWidth += effectiveWidths.date;
  if (visibility.sha) minSurfaceWidth += effectiveWidths.sha;

  return {
    visibility,
    widths: effectiveWidths,
    cssWidths: {
      branchTag: columnWidthCssValue("branchTag", branchOffset),
      graph: columnWidthCssValue("graph", effectiveGraphW),
      author: columnWidthCssValue("author", effectiveWidths.author),
      date: columnWidthCssValue("date", effectiveWidths.date),
      sha: columnWidthCssValue("sha", effectiveWidths.sha),
    },
    contentWidth: minSurfaceWidth,
    isCustom,
    branchOffset,
    graphColW: effectiveGraphW,
    minSurfaceWidth: Math.max(minSurfaceWidth, 240),
  };
}

/** Live pixel width of the flexible Commit message column for a given scroll
 * viewport width, or `undefined` when the column is hidden or unmeasured.
 * Note: in the default layout the date cell auto-sizes, so this width is an
 * approximation (CSS containment protects adjacent columns). */
export function computeMessageColumnWidth(
  layout: GraphColumnLayout,
  viewportWidth: number,
): number | undefined {
  if (!layout.visibility.message || viewportWidth <= 0) return undefined;
  const surfaceW = Math.max(viewportWidth, layout.minSurfaceWidth);
  const nonMessageW = layout.contentWidth - MIN_MESSAGE_COL_WIDTH;
  return Math.max(MIN_MESSAGE_COL_WIDTH, surfaceW - nonMessageW);
}
