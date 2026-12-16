import { describe, expect, it } from "vitest";
import {
  DEFAULT_COLUMN_MAX_VISIBLE,
  DEFAULT_INLINE_MAX_VISIBLE,
  NARROW_INLINE_MAX_VISIBLE,
  columnMaxVisibleForWidth,
  inlineMaxVisibleForWidth,
} from "./refVisibility";

describe("columnMaxVisibleForWidth", () => {
  it("caps narrow Branch / Tag columns to 1, default widths to 2, and wide columns to 3", () => {
    expect(columnMaxVisibleForWidth(120)).toBe(1);
    expect(columnMaxVisibleForWidth(179)).toBe(1);
    expect(columnMaxVisibleForWidth(180)).toBe(DEFAULT_COLUMN_MAX_VISIBLE);
    expect(columnMaxVisibleForWidth(279)).toBe(DEFAULT_COLUMN_MAX_VISIBLE);
    expect(columnMaxVisibleForWidth(280)).toBe(DEFAULT_INLINE_MAX_VISIBLE);
    expect(columnMaxVisibleForWidth(420)).toBe(DEFAULT_INLINE_MAX_VISIBLE);
  });
});

describe("inlineMaxVisibleForWidth", () => {
  it("defaults to 3 when width is omitted or >= 320px and tightens to 2 below 320px", () => {
    expect(inlineMaxVisibleForWidth()).toBe(DEFAULT_INLINE_MAX_VISIBLE);
    expect(inlineMaxVisibleForWidth(320)).toBe(DEFAULT_INLINE_MAX_VISIBLE);
    expect(inlineMaxVisibleForWidth(480)).toBe(DEFAULT_INLINE_MAX_VISIBLE);
    expect(inlineMaxVisibleForWidth(319)).toBe(NARROW_INLINE_MAX_VISIBLE);
    expect(inlineMaxVisibleForWidth(240)).toBe(NARROW_INLINE_MAX_VISIBLE);
  });
});
