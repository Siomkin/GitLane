import { describe, expect, it } from "vitest";
import { widestLineIndex } from "./widestLine";

describe("widestLineIndex", () => {
  it("picks the longest line, or 0 when there is none", () => {
    expect(widestLineIndex(["a", "abc", "ab"])).toBe(1);
    expect(widestLineIndex([])).toBe(0);
  });

  it("compares rendered columns: tabs reach the next stop, CJK takes two", () => {
    expect(widestLineIndex(["abcdefg", "\t\t"])).toBe(1);
    expect(widestLineIndex(["abc\t", "abcde"])).toBe(1);
    expect(widestLineIndex(["abcde", "漢字漢"])).toBe(1);
  });

  it("uses the tab size it is given", () => {
    expect(widestLineIndex(["abc", "\t"], 4)).toBe(1);
    expect(widestLineIndex(["abc", "\t"], 2)).toBe(0);
  });
});
