import { describe, expect, it } from "vitest";
import { DiffWhitespace } from "@/lib/ui";
import { useUi } from "@/store/ui";
import { sanitizeDiffWhitespace, sanitizeDiffWholeFile } from "./review";

describe("diff whitespace preference", () => {
  it("defaults to none, persists, and survives a repo switch", () => {
    try {
      expect(useUi.getState().diffWhitespace).toBe(DiffWhitespace.None);

      useUi.getState().setDiffWhitespace(DiffWhitespace.All);
      expect(useUi.getState().diffWhitespace).toBe(DiffWhitespace.All);

      const { partialize } = useUi.persist.getOptions();
      expect(partialize?.(useUi.getState())).toMatchObject({ diffWhitespace: DiffWhitespace.All });

      useUi.getState().onRepoSwitched();
      expect(useUi.getState().diffWhitespace).toBe(DiffWhitespace.All);
    } finally {
      useUi.getState().setDiffWhitespace(DiffWhitespace.None);
    }
  });

  it("sanitizes corrupt persisted values to none on rehydrate", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();
    expect(merge?.({ diffWhitespace: DiffWhitespace.None }, current).diffWhitespace).toBe(DiffWhitespace.None);
    expect(merge?.({ diffWhitespace: DiffWhitespace.Eol }, current).diffWhitespace).toBe(DiffWhitespace.Eol);
    expect(merge?.({ diffWhitespace: DiffWhitespace.Change }, current).diffWhitespace).toBe(DiffWhitespace.Change);
    expect(merge?.({ diffWhitespace: DiffWhitespace.All }, current).diffWhitespace).toBe(DiffWhitespace.All);
    expect(merge?.({ diffWhitespace: "invalid" }, current).diffWhitespace).toBe(DiffWhitespace.None);
    expect(merge?.({ diffWhitespace: 42 }, current).diffWhitespace).toBe(DiffWhitespace.None);
    expect(merge?.({ diffWhitespace: null }, current).diffWhitespace).toBe(DiffWhitespace.None);
    expect(sanitizeDiffWhitespace("bogus")).toBe(DiffWhitespace.None);
  });
});

describe("diff whole-file preference", () => {
  it("defaults to false, persists, and survives a repo switch", () => {
    try {
      expect(useUi.getState().diffWholeFile).toBe(false);

      useUi.getState().setDiffWholeFile(true);
      expect(useUi.getState().diffWholeFile).toBe(true);

      const { partialize } = useUi.persist.getOptions();
      expect(partialize?.(useUi.getState())).toMatchObject({ diffWholeFile: true });

      useUi.getState().onRepoSwitched();
      expect(useUi.getState().diffWholeFile).toBe(true);
    } finally {
      useUi.getState().setDiffWholeFile(false);
    }
  });

  it("sanitizes corrupt persisted values to false on rehydrate", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();
    expect(merge?.({ diffWholeFile: true }, current).diffWholeFile).toBe(true);
    expect(merge?.({ diffWholeFile: false }, current).diffWholeFile).toBe(false);
    expect(merge?.({ diffWholeFile: "true" as unknown as boolean }, current).diffWholeFile).toBe(false);
    expect(merge?.({ diffWholeFile: 1 as unknown as boolean }, current).diffWholeFile).toBe(false);
    expect(merge?.({ diffWholeFile: null as unknown as boolean }, current).diffWholeFile).toBe(false);
    expect(sanitizeDiffWholeFile("yes")).toBe(false);
    expect(sanitizeDiffWholeFile(true)).toBe(true);
  });
});

describe("selection view preference", () => {
  it("defaults to range, persists, and survives a repo switch", () => {
    try {
      expect(useUi.getState().selectionView).toBe("range");

      useUi.getState().setSelectionView("merged");
      expect(useUi.getState().selectionView).toBe("merged");

      const { partialize } = useUi.persist.getOptions();
      expect(partialize?.(useUi.getState())).toMatchObject({ selectionView: "merged" });

      useUi.getState().onRepoSwitched();
      expect(useUi.getState().selectionView).toBe("merged");
    } finally {
      useUi.getState().setSelectionView("range");
    }
  });

  it("drops the old saved merged default once, then keeps a deliberate choice (#881)", () => {
    const { migrate, merge } = useUi.persist.getOptions();
    const current = useUi.getState();
    const hydrate = (fromVersion: number) =>
      merge?.(migrate?.({ selectionView: "merged" }, fromVersion), current);
    expect(hydrate(2)?.selectionView).toBe("range");
    expect(hydrate(3)?.selectionView).toBe("merged");
  });

  it("sanitizes corrupt persisted values to range on rehydrate", () => {
    const { merge } = useUi.persist.getOptions();
    const current = useUi.getState();
    expect(merge?.({ selectionView: "range" }, current).selectionView).toBe("range");
    expect(merge?.({ selectionView: "merged" }, current).selectionView).toBe("merged");
    expect(merge?.({ selectionView: "invalid" }, current).selectionView).toBe("range");
    expect(merge?.({ selectionView: 42 }, current).selectionView).toBe("range");
    expect(merge?.({ selectionView: null }, current).selectionView).toBe("range");
  });
});
