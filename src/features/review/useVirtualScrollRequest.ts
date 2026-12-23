import { useEffect, useEffectEvent, useRef } from "react";
import type { Virtualizer } from "@tanstack/react-virtual";

/** Center a virtualized list on `targetIndex` once per unique `requestKey`.
 * Consuming each key at most once ensures row-index shifts (context expansion,
 * lazy loading, collapse/re-expand) never replay an old navigation request.
 * Pass `defer: true` when parent effects (e.g. stacked-review cache eviction)
 * may mutate rows on the same commit before scrolling. */
export function useVirtualScrollRequest<TScroll extends Element, TItem extends Element>(
  virtualizer: Virtualizer<TScroll, TItem>,
  targetIndex: number | null | undefined,
  requestKey: number | string | null | undefined,
  options?: { defer?: boolean },
): void {
  const defer = options?.defer ?? false;
  const lastConsumedKeyRef = useRef<number | string | null>(null);
  // StrictMode's remount makes the virtualizer drop the scroll it is still
  // correcting for measured row heights, so let the second mount ask again.
  useEffect(
    () => () => {
      lastConsumedKeyRef.current = null;
    },
    [],
  );
  const scrollToLatestTarget = useEffectEvent(() => {
    if (requestKey == null || lastConsumedKeyRef.current === requestKey) return;
    if (targetIndex == null || targetIndex < 0) return;
    lastConsumedKeyRef.current = requestKey;
    virtualizer.scrollToIndex(targetIndex, { align: "center" });
  });

  useEffect(() => {
    if (requestKey == null || lastConsumedKeyRef.current === requestKey) return;
    if (targetIndex == null || targetIndex < 0) return;
    if (!defer) {
      scrollToLatestTarget();
      return;
    }
    const timer = window.setTimeout(() => {
      scrollToLatestTarget();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [defer, requestKey, targetIndex]);
}
