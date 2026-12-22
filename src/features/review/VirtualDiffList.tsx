// Windowed scroller for a flat diff-row list. Owns its own scroll container (the
// single-file review gives each diff mode a dedicated scroll area), so the DOM
// holds only the visible rows plus overscan regardless of how many lines the
// file changed. Rows are dynamically measured because a pinned review note grows
// its row past the default line height.

import { memo, useRef, type ReactNode, type RefObject } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useVirtualScrollRequest } from "./useVirtualScrollRequest";

/** Default line-row height (unified rows are 22px; split rows 19px). Hunk-card
 * headers and comment-bearing rows are taller and get measured up from here. */
const ESTIMATED_ROW = 22;
/** WebKit scrolls ahead of React, so a fast fling on a tall window shows blank
 * space once it outruns this buffer. More rows cover more but slow each frame. */
const DIFF_OVERSCAN = 48;

/** Scrolling re-renders only the list, with the same `renderRow`, so rows that
 * stay mounted are skipped. A parent render passes a new one and redraws them. */
const RowBody = memo(RowContent) as typeof RowContent;

function RowContent<T>({
  row,
  index,
  renderRow,
}: {
  row: T;
  index: number;
  renderRow: (row: T, index: number) => ReactNode;
}) {
  return renderRow(row, index);
}

export function VirtualDiffList<T>({
  rows,
  getKey,
  renderRow,
  testId,
  scrollToIndex,
  scrollToKey,
  scrollElementRef,
}: {
  rows: T[];
  getKey: (row: T, index: number) => string;
  renderRow: (row: T, index: number) => ReactNode;
  testId?: string;
  /** Bring this row into view whenever the logical target changes (difference navigation). */
  scrollToIndex?: number | null;
  /** Logical identity of `scrollToIndex` so shifting row indices (e.g. context expansion)
   * does not re-center the viewport and override scroll anchoring. */
  scrollToKey?: string | null;
  /** Optional external ref to the scroll container (used for scroll-anchored context expansion). */
  scrollElementRef?: RefObject<HTMLDivElement | null>;
}) {
  const internalRef = useRef<HTMLDivElement>(null);
  const scrollRef = scrollElementRef ?? internalRef;
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ESTIMATED_ROW,
    overscan: DIFF_OVERSCAN,
    getItemKey: (index) => getKey(rows[index], index),
  });
  const items = virtualizer.getVirtualItems();
  const targetKey = scrollToKey !== undefined ? scrollToKey : scrollToIndex;
  useVirtualScrollRequest(virtualizer, scrollToIndex, targetKey);

  return (
    <div
      ref={scrollRef}
      data-testid={testId}
      className="absolute inset-0 overflow-auto bg-white dark:bg-neutral-800"
    >
      <div style={{ height: virtualizer.getTotalSize(), position: "relative", width: "100%" }}>
        {items.map((item) => (
          <div
            key={item.key}
            data-index={item.index}
            ref={virtualizer.measureElement}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${item.start}px)`,
            }}
          >
            <RowBody row={rows[item.index]} index={item.index} renderRow={renderRow} />
          </div>
        ))}
      </div>
    </div>
  );
}
