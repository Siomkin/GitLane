import { useLayoutEffect, useReducer } from "react";
import { isDiceBearStyle, type CommitAvatarStyle } from "@/lib/commitAvatars";
import {
  ensureDiceBearStyleLoaded,
  subscribeDiceBearStyles,
} from "@/lib/dicebearAvatar";
import { subscribeCommitAvatarImages } from "./commitAvatarImages";

/** Load the active procedural avatar style on demand and subscribe to style
 * readiness + decoded canvas bitmaps. Returns a revision counter that
 * invalidates `GraphLayer`'s paint effect. */
export function useCommitAvatarImages(
  enabled: boolean,
  style: CommitAvatarStyle,
): number {
  const [revision, bumpRevision] = useReducer((value: number) => value + 1, 0);

  // Subscribe in layout phase so the listener is active before `GraphLayer`'s
  // `useLayoutEffect` paint kicks off initial avatar image decodes.
  useLayoutEffect(() => {
    if (!enabled || !isDiceBearStyle(style)) return;
    const unsubStyles = subscribeDiceBearStyles(bumpRevision);
    const unsubImages = subscribeCommitAvatarImages(bumpRevision);
    void ensureDiceBearStyleLoaded(style).catch(() => {});
    return () => {
      unsubStyles();
      unsubImages();
    };
  }, [enabled, style]);

  return revision;
}
