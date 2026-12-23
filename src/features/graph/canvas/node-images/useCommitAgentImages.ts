import { useLayoutEffect, useReducer } from "react";
import {
  preloadCommitAgentImages,
  subscribeCommitAgentImages,
} from "./commitAgentImages";

/** Warm the fixed local icon set only while icon rendering is enabled. The
 * returned revision invalidates the canvas paint after each async decode. */
export function useCommitAgentImages(enabled: boolean): number {
  const [revision, bumpRevision] = useReducer((value: number) => value + 1, 0);

  // Subscribe in layout phase so the listener is active before `GraphLayer`'s
  // `useLayoutEffect` paint reads ready agent bitmaps.
  useLayoutEffect(() => {
    if (!enabled) return;
    const unsubscribe = subscribeCommitAgentImages(bumpRevision);
    preloadCommitAgentImages();
    return unsubscribe;
  }, [enabled]);

  return revision;
}
