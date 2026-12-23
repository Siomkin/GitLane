import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureDiceBearStyleLoaded } from "@/lib/dicebearAvatar";
import {
  MAX_AVATAR_BITMAPS,
  clearCommitAvatarImageCache,
  commitAvatarImageCacheSize,
  getOrLoadCommitAvatarImage,
  subscribeCommitAvatarImages,
} from "./commitAvatarImages";

class MockImage {
  static instances: MockImage[] = [];
  decoding = "";
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  #src = "";

  constructor() {
    MockImage.instances.push(this);
  }

  get src() {
    return this.#src;
  }

  set src(value: string) {
    this.#src = value;
  }
}

describe("commitAvatarImages", () => {
  beforeEach(async () => {
    MockImage.instances = [];
    vi.stubGlobal("Image", MockImage);
    await ensureDiceBearStyleLoaded("thumbs");
  });

  afterEach(() => {
    clearCommitAvatarImageCache();
    vi.unstubAllGlobals();
  });

  it("returns null while decoding, coalesces notifications, and returns ready image afterwards", async () => {
    const listener = vi.fn();
    const unsub = subscribeCommitAvatarImages(listener);

    expect(getOrLoadCommitAvatarImage("thumbs", "alice@example.com")).toBeNull();
    expect(getOrLoadCommitAvatarImage("thumbs", "bob@example.com")).toBeNull();
    expect(MockImage.instances).toHaveLength(2);
    expect(MockImage.instances[0].src.startsWith("data:image/svg+xml")).toBe(true);

    // Complete both decodes in the same tick; listeners should coalesce to one notification.
    MockImage.instances[0].onload?.();
    MockImage.instances[1].onload?.();
    await Promise.resolve();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(getOrLoadCommitAvatarImage("thumbs", "alice@example.com")).toBe(
      MockImage.instances[0],
    );
    expect(getOrLoadCommitAvatarImage("thumbs", "bob@example.com")).toBe(
      MockImage.instances[1],
    );

    unsub();
  });

  it("falls back to null when image decoding fails without notifying", async () => {
    const listener = vi.fn();
    const unsub = subscribeCommitAvatarImages(listener);

    expect(getOrLoadCommitAvatarImage("thumbs", "broken@example.com")).toBeNull();
    MockImage.instances[0].onerror?.();
    await Promise.resolve();

    expect(listener).not.toHaveBeenCalled();
    expect(getOrLoadCommitAvatarImage("thumbs", "broken@example.com")).toBeNull();
    expect(MockImage.instances).toHaveLength(1);

    unsub();
  });

  it("bounds retained bitmaps to MAX_AVATAR_BITMAPS and detaches evicted handlers", async () => {
    const listener = vi.fn();
    const unsub = subscribeCommitAvatarImages(listener);

    for (let i = 0; i < MAX_AVATAR_BITMAPS + 10; i++) {
      getOrLoadCommitAvatarImage("thumbs", `user-${i}@example.com`);
    }

    expect(commitAvatarImageCacheSize()).toBe(MAX_AVATAR_BITMAPS);
    // Earliest evicted image must have detached its handlers.
    expect(MockImage.instances[0].onload).toBeNull();
    expect(MockImage.instances[0].onerror).toBeNull();

    // Re-requesting an evicted entry re-decodes cleanly.
    const countBefore = MockImage.instances.length;
    expect(getOrLoadCommitAvatarImage("thumbs", "user-0@example.com")).toBeNull();
    expect(MockImage.instances.length).toBe(countBefore + 1);
    expect(commitAvatarImageCacheSize()).toBe(MAX_AVATAR_BITMAPS);

    unsub();
  });
});
