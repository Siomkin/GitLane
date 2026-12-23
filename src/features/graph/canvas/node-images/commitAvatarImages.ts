import type { CommitNodeIdentity } from "@/lib/commitAgents";
import {
  isDiceBearStyle,
  resolveAvatarSeed,
  type CommitAvatarStyle,
  type DiceBearStyleId,
} from "@/lib/commitAvatars";
import { diceBearAvatarDataUri } from "@/lib/dicebearAvatar";
import { readyCommitAgentImage } from "./commitAgentImages";
import type { CommitNodeBadge } from "@/features/graph/canvas/commitNodePainter";

type ImageStatus = "loading" | "ready" | "failed";

interface CachedAvatarImage {
  image: HTMLImageElement;
  status: ImageStatus;
}

/** Hard upper bound on retained decoded procedural avatar bitmaps for canvas
 * painting so large repository histories never grow image memory unboundedly. */
export const MAX_AVATAR_BITMAPS = 256;

const cache = new Map<string, CachedAvatarImage>();
const listeners = new Set<() => void>();
let notifyScheduled = false;

function scheduleNotify(): void {
  if (notifyScheduled || listeners.size === 0) return;
  notifyScheduled = true;
  const flush = () => {
    notifyScheduled = false;
    for (const listener of listeners) listener();
  };
  if (typeof queueMicrotask === "function") {
    queueMicrotask(flush);
  } else {
    void Promise.resolve().then(flush);
  }
}

function evictOldestIfFull(): void {
  if (cache.size < MAX_AVATAR_BITMAPS) return;
  const oldestKey = cache.keys().next().value;
  if (oldestKey === undefined) return;
  const evicted = cache.get(oldestKey);
  if (evicted) {
    evicted.image.onload = null;
    evicted.image.onerror = null;
  }
  cache.delete(oldestKey);
}

/** Return a decoded `HTMLImageElement` for `(style, effectiveSeed)` if ready,
 * refreshing its LRU recency. On a cache miss, kicks off async decoding from
 * the local SVG data URI and returns `null` so the caller paints initials
 * until the coalesced repaint fires. */
export function getOrLoadCommitAvatarImage(
  style: DiceBearStyleId,
  effectiveSeed: string,
): HTMLImageElement | null {
  const key = `${style}\0${effectiveSeed}`;
  const existing = cache.get(key);
  if (existing) {
    cache.delete(key);
    cache.set(key, existing);
    return existing.status === "ready" ? existing.image : null;
  }

  if (typeof Image === "undefined") return null;
  const dataUri = diceBearAvatarDataUri(style, effectiveSeed);
  if (!dataUri) return null;

  evictOldestIfFull();

  const image = new Image();
  image.decoding = "async";
  const entry: CachedAvatarImage = { image, status: "loading" };
  cache.set(key, entry);

  image.onload = () => {
    if (cache.get(key) !== entry) return;
    entry.status = "ready";
    scheduleNotify();
  };
  image.onerror = () => {
    if (cache.get(key) !== entry) return;
    entry.status = "failed";
  };
  image.src = dataUri;

  return entry.status === "ready" ? entry.image : null;
}

export function subscribeCommitAvatarImages(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Resolve the human node bitmap and co-author badge for one visible commit. */
export function resolveCommitNodeBitmaps(
  identity: CommitNodeIdentity | null,
  authorEmail: string,
  authorName: string,
  style: CommitAvatarStyle,
  globalSeed: string,
  identitySeeds: Record<string, string>,
): { humanImage: HTMLImageElement | null; badge: CommitNodeBadge | null } {
  const procedural = isDiceBearStyle(style) ? style : null;
  const humanImage =
    identity?.kind === "human" && procedural
      ? getOrLoadCommitAvatarImage(
          procedural,
          resolveAvatarSeed(authorEmail, authorName, globalSeed, identitySeeds),
        )
      : null;

  const coAuthors = identity && identity.kind !== "fallback" ? identity.coAuthors : [];
  if (coAuthors.length === 0) return { humanImage, badge: null };

  const first = coAuthors[0];
  let badgeImage: HTMLImageElement | null = null;
  let fullBleed = false;
  if (coAuthors.length === 1) {
    if (first.agent) {
      badgeImage = readyCommitAgentImage(first.agent);
    } else if (procedural) {
      badgeImage = getOrLoadCommitAvatarImage(
        procedural,
        resolveAvatarSeed(first.email, first.name, globalSeed, identitySeeds),
      );
      fullBleed = badgeImage !== null;
    }
  }

  return {
    humanImage,
    badge: {
      count: coAuthors.length,
      initials: first.initials,
      color: first.color,
      image: badgeImage,
      fullBleed,
    },
  };
}

/** Test-only helper to inspect retained bitmap count. */
export function commitAvatarImageCacheSize(): number {
  return cache.size;
}

/** Test-only helper to clear retained bitmaps and detach pending callbacks. */
export function clearCommitAvatarImageCache(): void {
  for (const entry of cache.values()) {
    entry.image.onload = null;
    entry.image.onerror = null;
  }
  cache.clear();
}
