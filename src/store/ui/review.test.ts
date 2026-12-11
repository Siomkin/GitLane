import { describe, expect, it } from "vitest";
import { DiffWhitespace } from "@/lib/ui";
import { useUi } from "@/store/ui";
import { sanitizeDiffWhitespace } from "./review";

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
