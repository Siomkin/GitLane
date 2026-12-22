import { describe, expect, it } from "vitest";
import { isImeKey } from "./ime";

describe("isImeKey", () => {
  it("is true while composing and for WebKit's confirming keydown (229 after compositionend)", () => {
    expect(isImeKey({ isComposing: true, keyCode: 13 })).toBe(true);
    expect(isImeKey({ isComposing: false, keyCode: 229 })).toBe(true);
    expect(isImeKey({ keyCode: 229, nativeEvent: { isComposing: false } })).toBe(true);
    expect(isImeKey({ keyCode: 13, nativeEvent: { isComposing: true } })).toBe(true);
  });

  it("is false for an ordinary key", () => {
    expect(isImeKey({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeKey({ keyCode: 13, nativeEvent: { isComposing: false } })).toBe(false);
  });
});
