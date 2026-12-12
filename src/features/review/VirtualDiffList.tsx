// Windowed scroller for a flat diff-row list. Owns its own scroll container (the
// single-file review gives each diff mode a dedicated scroll area), so the DOM
// holds only the visible rows plus overscan regardless of how many lines the
// file changed. Rows are dynamically measured because a pinned review note grows
// its row past the default line height.

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

/** Default line-row height (unified rows are 22px; split rows 19px). Hunk-card
 * headers and comment-bearing rows are taller and get measured up from here. */
const ESTIMATED_ROW = 22;
/** Generous overscan: diff scrolling is fast and rows are cheap, so keep a
 * comfortable buffer above/below the viewport to avoid blank flashes. */
const DIFF_OVERSCAN = 24;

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
  const scrollToIndexRef = useRef(scrollToIndex);
  scrollToIndexRef.current = scrollToIndex;
  const virtualizerRef = useRef(virtualizer);
  virtualizerRef.current = virtualizer;
  const targetKey = scrollToKey !== undefined ? scrollToKey : scrollToIndex;
  useEffect(() => {
    const idx = scrollToIndexRef.current;
    if (targetKey != null && idx != null && idx >= 0) {
      virtualizerRef.current.scrollToIndex(idx, { align: "center" });
    }
  }, [targetKey]);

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
            {renderRow(rows[item.index], item.index)}
          </div>
        ))}
      </div>
    </div>
  );
}
