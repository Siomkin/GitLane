import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCommitAvatarImages } from "./useCommitAvatarImages";

const styleListeners = new Set<() => void>();
const imageListeners = new Set<() => void>();

const ensureDiceBearStyleLoaded = vi.fn<() => Promise<void>>(() => Promise.resolve());

vi.mock("@/lib/dicebearAvatar", () => ({
  ensureDiceBearStyleLoaded: (...args: []) => ensureDiceBearStyleLoaded(...args),
  subscribeDiceBearStyles: (listener: () => void) => {
    styleListeners.add(listener);
    return () => {
      styleListeners.delete(listener);
    };
  },
}));

vi.mock("./commitAvatarImages", () => ({
  subscribeCommitAvatarImages: (listener: () => void) => {
    imageListeners.add(listener);
    return () => {
      imageListeners.delete(listener);
    };
  },
}));

afterEach(() => {
  styleListeners.clear();
  imageListeners.clear();
  ensureDiceBearStyleLoaded.mockReset();
  ensureDiceBearStyleLoaded.mockImplementation(() => Promise.resolve());
});

describe("useCommitAvatarImages", () => {
  it("stays idle when disabled or when Initials style is active", () => {
    const { result, rerender } = renderHook(
      ({ enabled, style }: { enabled: boolean; style: "initials" | "thumbs" }) =>
        useCommitAvatarImages(enabled, style),
      { initialProps: { enabled: false, style: "thumbs" } },
    );

    expect(result.current).toBe(0);
    expect(styleListeners.size).toBe(0);
    expect(imageListeners.size).toBe(0);
    expect(ensureDiceBearStyleLoaded).not.toHaveBeenCalled();

    rerender({ enabled: true, style: "initials" });
    expect(result.current).toBe(0);
    expect(styleListeners.size).toBe(0);
    expect(imageListeners.size).toBe(0);
    expect(ensureDiceBearStyleLoaded).not.toHaveBeenCalled();
  });

  it("loads the active DiceBear style, bumps revision on style/image updates, and unsubscribes on unmount", () => {
    const { result, unmount } = renderHook(() => useCommitAvatarImages(true, "thumbs"));

    expect(result.current).toBe(0);
    expect(ensureDiceBearStyleLoaded).toHaveBeenCalledWith("thumbs");
    expect(styleListeners.size).toBe(1);
    expect(imageListeners.size).toBe(1);

    act(() => {
      for (const listener of styleListeners) listener();
    });
    expect(result.current).toBe(1);

    act(() => {
      for (const listener of imageListeners) listener();
    });
    expect(result.current).toBe(2);

    unmount();
    expect(styleListeners.size).toBe(0);
    expect(imageListeners.size).toBe(0);
  });

  it("ignores style-loader rejections without throwing", async () => {
    ensureDiceBearStyleLoaded.mockRejectedValueOnce(new Error("chunk failed"));
    const { result } = renderHook(() => useCommitAvatarImages(true, "identicon"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBe(0);
    expect(ensureDiceBearStyleLoaded).toHaveBeenCalledWith("identicon");
  });
});
