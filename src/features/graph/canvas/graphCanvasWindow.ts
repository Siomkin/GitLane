// Pure stable canvas-window calculation for the virtualized commit graph.
// Keeps the swimlane <canvas> at a constant bounded height across the full
// scroll range (top overscan ramp, middle, and bottom overscan ramp) while
// covering every mounted virtual row and clamping within `surfaceHeight`.

export interface GraphCanvasWindowInput {
  readonly firstItemStart: number;
  readonly lastItemEnd: number;
  readonly scrollMargin: number;
  readonly scrollViewportHeight: number;
  readonly surfaceHeight: number;
  readonly rowHeight: number;
  readonly overscanRows: number;
}

export interface GraphCanvasWindow {
  readonly top: number;
  readonly height: number;
}

export function computeGraphCanvasWindow({
  firstItemStart,
  lastItemEnd,
  scrollMargin,
  scrollViewportHeight,
  surfaceHeight,
  rowHeight,
  overscanRows,
}: GraphCanvasWindowInput): GraphCanvasWindow {
  const mountedTop = Math.max(0, firstItemStart - scrollMargin);
  const mountedEnd = Math.max(mountedTop + rowHeight, lastItemEnd - scrollMargin);
  const mountedHeight = mountedEnd - mountedTop;
  const visibleRows = Math.max(1, Math.ceil(scrollViewportHeight / rowHeight));
  const targetHeight = Math.min(surfaceHeight, (visibleRows + 1 + 2 * overscanRows) * rowHeight);
  const height = Math.min(surfaceHeight, Math.max(rowHeight, mountedHeight, targetHeight));
  const top = Math.max(0, Math.min(mountedTop, surfaceHeight - height));
  return { top, height };
}
