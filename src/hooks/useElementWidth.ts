import { useEffect, useState, type RefObject } from "react";

/** Read an element's inline width from a `ResizeObserverEntry` when available,
 * falling back to `getBoundingClientRect().width`. Returns `0` when unmeasured. */
export function readElementWidth(
  element: HTMLElement | null,
  entry?: ResizeObserverEntry,
): number {
  const observed = entry?.borderBoxSize?.[0]?.inlineSize || entry?.contentRect?.width || 0;
  if (observed > 0) return Math.ceil(observed);
  if (!element) return 0;
  const measured = element.getBoundingClientRect().width;
  return measured > 0 ? Math.ceil(measured) : 0;
}

/** Observe an element's rendered inline width with `ResizeObserver`. Returns `0`
 * before layout (e.g. initial mount or layout-less DOM tests). */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = (entry?: ResizeObserverEntry) => {
      setWidth(readElementWidth(element, entry));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => measure(entries[0]));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return width;
}
