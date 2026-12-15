import { parseSync } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DICEBEAR_AVATAR_STYLES } from "./commitAvatars";
import loaderSource from "./dicebearAvatar.ts?raw";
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

  it("limits the lite loader to the seven reviewed CC0 style imports", async () => {
    // Keep this list independent of the production registry so additions require review.
    const approved = ["glass", "identicon", "lorelei", "pixel-art", "rings", "shapes", "thumbs"];
    expect([...DICEBEAR_AVATAR_STYLES].sort()).toEqual(approved);
    const paths = approved.map((id) => `@dicebear/styles/${id}.json`);
    const { module, errors } = parseSync("dicebearAvatar.ts", loaderSource);
    expect(errors).toEqual([]);
    expect(module.staticImports.map(({ moduleRequest }) => moduleRequest.value))
      .not.toContainEqual(expect.stringMatching(/^@dicebear\/styles(?:\/|$)/));

    const imports = module.dynamicImports.map(({ moduleRequest: { start, end } }) => {
      const request = loaderSource.slice(start, end);
      // Reject computed paths, including template strings.
      expect(request).toMatch(/^["'][^"']+["']$/);
      return request.slice(1, -1);
    });
    expect(imports.sort()).toEqual(["@dicebear/core/lite", ...paths]);

    for (const path of paths) {
      const style = await vi.importActual(path);
      expect(style, path).toMatchObject({
        default: {
          meta: {
            license: {
              name: "CC0 1.0",
              url: "https://creativecommons.org/publicdomain/zero/1.0/",
            },
          },
        },
      });
    }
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
