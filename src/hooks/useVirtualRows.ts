import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";

/** Rows mounted beyond each edge of the viewport, so a fast scroll never shows a gap. */
const OVERSCAN = 10;
/** Viewport assumed before the scroll container is measured (and in tests,
 * which have no layout): roughly one inspector's height of rows. */
const INITIAL_RECT = { width: 0, height: 1000 };

/** The nearest ancestor that scrolls vertically: a shared `overflow-auto` body
 * that also holds the header and sibling sections. */
export function scrollParent(el: Element): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

/** Virtualizes a list that does not own its scroll container. The list keeps
 * scrolling with the content around it, and `scrollMargin` (its offset in
 * that container) is re-read on scroll and whenever the container's children
 * resize or are added/removed, so content above the list never misaligns the
 * window. Rows in `keep` stay mounted wherever the viewport is. */
export function useVirtualRows(
  listRef: RefObject<HTMLElement | null>,
  count: number,
  estimateSize: (index: number) => number,
  getItemKey: (index: number) => string,
  keep: number[] = [],
) {
  const keepKey = keep.join();
  const rangeExtractor = useCallback(
    (range: Range) => {
      const kept = keepKey === "" ? [] : keepKey.split(",").map(Number).filter((index) => index < range.count);
      return [...new Set([...kept, ...defaultRangeExtractor(range)])].sort((a, b) => a - b);
    },
    [keepKey],
  );
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  // Set once the scroll parent is known; also run on every scroll, which
  // catches a shift above the list that resized none of the observed children.
  const updateMargin = useRef(() => {});

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const parent = scrollParent(list);
    setScrollEl(parent);
    if (!parent) return;
    const update = () =>
      setScrollMargin(
        list.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop,
      );
    updateMargin.current = update;
    update();
    if (typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(update);
    const observeAll = () => {
      // Start over so children that were removed are no longer held.
      resize.disconnect();
      resize.observe(parent);
      for (const child of parent.children) resize.observe(child);
    };
    observeAll();
    // A child inserted above the list (e.g. the filter field) moves it without
    // resizing anything already observed.
    const mutation = new MutationObserver(() => {
      observeAll();
      update();
    });
    mutation.observe(parent, { childList: true });
    return () => {
      updateMargin.current = () => {};
      resize.disconnect();
      mutation.disconnect();
    };
  }, [listRef]);

  return useVirtualizer({
    count,
    getScrollElement: () => scrollEl,
    estimateSize,
    getItemKey,
    overscan: OVERSCAN,
    rangeExtractor,
    scrollMargin,
    initialRect: INITIAL_RECT,
    // Mount new rows in the same frame as the scroll, or a fast fling shows blanks.
    useFlushSync: true,
    onChange: () => updateMargin.current(),
  });
}
