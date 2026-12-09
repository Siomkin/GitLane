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

/** Minimum width reserved for the flexible Commit message column. */
const MIN_MESSAGE_COL_WIDTH = 240;

export interface GraphColumnLayout {
  visibility: GraphColumnVisibility;
  widths: GraphColumnWidths;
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
): GraphColumnLayout {
  const isCustom = !isDefaultGraphColumns(visibility);
  const branchOffset = visibility.branchTag ? widths.branchTag : 0;
  const effectiveGraphW = visibility.graph ? graphColW : 0;

  let minSurfaceWidth = branchOffset + effectiveGraphW;
  if (visibility.message) minSurfaceWidth += MIN_MESSAGE_COL_WIDTH;
  if (visibility.author) minSurfaceWidth += widths.author;
  if (visibility.date) minSurfaceWidth += widths.date;
  if (visibility.sha) minSurfaceWidth += widths.sha;

  return {
    visibility,
    widths,
    isCustom,
    branchOffset,
    graphColW: effectiveGraphW,
    minSurfaceWidth: Math.max(minSurfaceWidth, 240),
  };
}
