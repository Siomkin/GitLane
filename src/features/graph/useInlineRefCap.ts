import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { observeElementRect, type Rect, type Virtualizer } from "@tanstack/react-virtual";
import {
  DEFAULT_INLINE_MAX_VISIBLE,
  computeMessageColumnWidth,
  inlineMaxVisibleForWidth,
  type GraphColumnLayout,
} from "./columns";

/** Derive the discrete inline ref cap (2 vs 3) from TanStack Virtual's single
 * ResizeObserver so memoized CommitRows skip re-renders during continuous
 * horizontal resizing and no duplicate ResizeObserver is created. */
export function useInlineRefCap(columnLayout: GraphColumnLayout) {
  const columnLayoutRef = useRef(columnLayout);
  const scrollWidthRef = useRef<number | null>(null);
  const [inlineMaxVisible, setInlineMaxVisible] = useState(DEFAULT_INLINE_MAX_VISIBLE);

  useLayoutEffect(() => {
    columnLayoutRef.current = columnLayout;
    if (scrollWidthRef.current !== null) {
      setInlineMaxVisible(
        inlineMaxVisibleForWidth(computeMessageColumnWidth(columnLayout, scrollWidthRef.current)),
      );
    }
  }, [columnLayout]);

  const observeScrollRect = useCallback(
    (instance: Virtualizer<HTMLDivElement, Element>, cb: (rect: Rect) => void) =>
      observeElementRect(instance, (rect) => {
        scrollWidthRef.current = rect.width;
        setInlineMaxVisible(
          inlineMaxVisibleForWidth(computeMessageColumnWidth(columnLayoutRef.current, rect.width)),
        );
        cb(rect);
      }),
    [],
  );

  return { inlineMaxVisible, observeScrollRect };
}
