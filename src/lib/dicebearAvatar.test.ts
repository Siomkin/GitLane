import { afterEach, describe, expect, it, vi } from "vitest";
import { DICEBEAR_AVATAR_STYLES } from "./commitAvatars";
import {
  MAX_SVG_URI_ENTRIES,
  clearDiceBearAvatarCache,
  diceBearAvatarCacheSize,
  diceBearAvatarDataUri,
  ensureDiceBearStyleLoaded,
  getDiceBearStylesRevision,
  isDiceBearStyleLoaded,
  subscribeDiceBearStyles,
} from "./dicebearAvatar";

describe("dicebearAvatar", () => {
  afterEach(() => {
    clearDiceBearAvatarCache();
    vi.restoreAllMocks();
  });

  it("loads all 7 curated CC0 styles locally with zero network requests", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const listener = vi.fn();
    const unsub = subscribeDiceBearStyles(listener);

    for (const style of DICEBEAR_AVATAR_STYLES) {
      await ensureDiceBearStyleLoaded(style);
      expect(isDiceBearStyleLoaded(style)).toBe(true);
      const uri = diceBearAvatarDataUri(style, "alice@example.com");
      expect(uri).not.toBeNull();
      expect(uri!.startsWith("data:image/svg+xml")).toBe(true);
    }

    unsub();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getDiceBearStylesRevision()).toBeGreaterThan(0);
    expect(listener).toHaveBeenCalled();
  });

  it("produces deterministic data URIs for the same style and seed", async () => {
    await ensureDiceBearStyleLoaded("identicon");
    const first = diceBearAvatarDataUri("identicon", "alice@example.com");
    clearDiceBearAvatarCache();
    const second = diceBearAvatarDataUri("identicon", "alice@example.com");
    const other = diceBearAvatarDataUri("identicon", "bob@example.com");

    expect(first).toBe(second);
    expect(first).not.toBe(other);
  });

  it("bounds the SVG data URI cache to MAX_SVG_URI_ENTRIES via LRU eviction", async () => {
    await ensureDiceBearStyleLoaded("thumbs");
    for (let i = 0; i < MAX_SVG_URI_ENTRIES + 25; i++) {
      const uri = diceBearAvatarDataUri("thumbs", `user-${i}@example.com`);
      expect(uri).not.toBeNull();
    }
    expect(diceBearAvatarCacheSize()).toBe(MAX_SVG_URI_ENTRIES);
  });
});
