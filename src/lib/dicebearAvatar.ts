import type { Style } from "@dicebear/core/lite";
import type { DiceBearStyleId } from "./commitAvatars";

/** Closed registry of curated CC0 1.0 DiceBear styles.
 * `@dicebear/core/lite` skips runtime JSON-schema validation, so style inputs
 * MUST remain strictly closed to these build-time-bundled static JSON imports
 * (never external or user-supplied JSON). */
const STYLE_LOADERS: Record<DiceBearStyleId, () => Promise<{ default: unknown }>> = {
  thumbs: () => import("@dicebear/styles/thumbs.json"),
  "pixel-art": () => import("@dicebear/styles/pixel-art.json"),
  identicon: () => import("@dicebear/styles/identicon.json"),
  shapes: () => import("@dicebear/styles/shapes.json"),
  rings: () => import("@dicebear/styles/rings.json"),
  glass: () => import("@dicebear/styles/glass.json"),
  lorelei: () => import("@dicebear/styles/lorelei.json"),
};

type DiceBearLiteModule = typeof import("@dicebear/core/lite");

export const MAX_SVG_URI_ENTRIES = 512;
const AVATAR_SVG_SIZE = 96;

let coreModule: DiceBearLiteModule | null = null;
let corePromise: Promise<DiceBearLiteModule> | null = null;

const loadedStyles = new Map<DiceBearStyleId, Style>();
const inflightStyles = new Map<DiceBearStyleId, Promise<void>>();
const svgUriCache = new Map<string, string>();
const listeners = new Set<() => void>();
let stylesRevision = 0;

function notifyStyleListeners(): void {
  stylesRevision += 1;
  for (const listener of listeners) {
    listener();
  }
}

function loadCore(): Promise<DiceBearLiteModule> {
  if (coreModule) return Promise.resolve(coreModule);
  if (!corePromise) {
    corePromise = import("@dicebear/core/lite")
      .then((mod) => {
        coreModule = mod;
        return mod;
      })
      .catch((err) => {
        corePromise = null;
        throw err;
      });
  }
  return corePromise;
}

export function subscribeDiceBearStyles(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDiceBearStylesRevision(): number {
  return stylesRevision;
}

export function isDiceBearStyleLoaded(style: DiceBearStyleId): boolean {
  return coreModule !== null && loadedStyles.has(style);
}

/** Lazy-load `@dicebear/core/lite` and the requested CC0 style JSON once,
 * notifying subscribers when ready so canvas and DOM surfaces re-render. */
export function ensureDiceBearStyleLoaded(style: DiceBearStyleId): Promise<void> {
  if (isDiceBearStyleLoaded(style)) return Promise.resolve();
  const existing = inflightStyles.get(style);
  if (existing) return existing;

  const promise = Promise.all([loadCore(), STYLE_LOADERS[style]()])
    .then(([core, styleMod]) => {
      loadedStyles.set(style, new core.Style(styleMod.default));
      inflightStyles.delete(style);
      notifyStyleListeners();
    })
    .catch((err) => {
      inflightStyles.delete(style);
      throw err;
    });

  inflightStyles.set(style, promise);
  return promise;
}

/** Synchronously render a deterministic `data:image/svg+xml` URI for a loaded
 * style and seed, backed by an O(1) bounded LRU cache. Returns `null` if the
 * style chunk is not loaded yet. */
export function diceBearAvatarDataUri(
  style: DiceBearStyleId,
  seed: string,
): string | null {
  const core = coreModule;
  const styleInstance = loadedStyles.get(style);
  if (!core || !styleInstance) return null;

  const key = `${style}\0${seed}`;
  const cached = svgUriCache.get(key);
  if (cached !== undefined) {
    svgUriCache.delete(key);
    svgUriCache.set(key, cached);
    return cached;
  }

  const uri = new core.Avatar(styleInstance, {
    seed,
    size: AVATAR_SVG_SIZE,
  }).toDataUri();

  if (svgUriCache.size >= MAX_SVG_URI_ENTRIES) {
    const oldestKey = svgUriCache.keys().next().value;
    if (oldestKey !== undefined) {
      svgUriCache.delete(oldestKey);
    }
  }
  svgUriCache.set(key, uri);
  return uri;
}

/** Test-only helper to inspect current SVG URI cache size. */
export function diceBearAvatarCacheSize(): number {
  return svgUriCache.size;
}

/** Test-only helper to clear the SVG URI cache. */
export function clearDiceBearAvatarCache(): void {
  svgUriCache.clear();
}
