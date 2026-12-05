import { describe, expect, it } from "vitest";
import { formatDate } from "./historyRowShared";

describe("formatDate", () => {
  it("formats normal Unix timestamps without returning Invalid Date", () => {
    expect(formatDate(0)).not.toBe("Invalid Date");
    expect(formatDate(1_700_000_000)).not.toBe("Invalid Date");
  });

  it("formats ECMAScript Date boundary timestamps without throwing", () => {
    expect(formatDate(8.64e12)).not.toBe("Invalid Date");
    expect(formatDate(-8.64e12)).not.toBe("Invalid Date");
  });

  it("returns Invalid Date for out-of-range or non-finite timestamps", () => {
    for (const timestamp of [
      1e15,
      -1e15,
      8.64e12 + 1,
      -8.64e12 - 1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      expect(formatDate(timestamp)).toBe("Invalid Date");
    }
  });
});
