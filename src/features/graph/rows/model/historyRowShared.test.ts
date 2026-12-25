import { afterEach, describe, expect, it } from "vitest";
import { getDateTimeFormatter } from "@/lib/i18n/format";
import { applyLocale, resetToDefaultLocale } from "@/lib/i18n/instance";
import { formatDate, formatFullDate } from "./historyRowShared";

afterEach(() => {
  resetToDefaultLocale();
});

describe("formatDate", () => {
  it("formats normal Unix timestamps without returning Invalid Date", () => {
    expect(formatDate(0)).not.toBe("Invalid Date");
    expect(formatDate(1_700_000_000)).not.toBe("Invalid Date");
  });

  it("uses shortMonthDay for timestamps in the current local year and mediumDate for other years", () => {
    const now = new Date(2026, 5, 22, 12, 0, 0);
    const sameYearTs = Math.floor(new Date(2026, 2, 15, 10, 30, 0).getTime() / 1000);
    const prevYearTs = Math.floor(new Date(2024, 5, 22, 10, 30, 0).getTime() / 1000);
    const nextYearTs = Math.floor(new Date(2027, 0, 5, 10, 30, 0).getTime() / 1000);

    expect(formatDate(sameYearTs, undefined, now)).toBe(
      getDateTimeFormatter("shortMonthDay", "en").format(sameYearTs * 1000),
    );
    expect(formatDate(sameYearTs, undefined, now)).not.toContain("2026");

    expect(formatDate(prevYearTs, undefined, now)).toBe(
      getDateTimeFormatter("mediumDate", "en").format(prevYearTs * 1000),
    );
    expect(formatDate(prevYearTs, undefined, now)).toContain("2024");

    expect(formatDate(nextYearTs, undefined, now)).toBe(
      getDateTimeFormatter("mediumDate", "en").format(nextYearTs * 1000),
    );
    expect(formatDate(nextYearTs, undefined, now)).toContain("2027");
  });

  it("includes localized hour and minute when showTime is enabled", () => {
    const now = new Date(2026, 5, 22, 12, 0, 0);
    const sameYearTs = Math.floor(new Date(2026, 2, 15, 14, 35, 0).getTime() / 1000);
    const prevYearTs = Math.floor(new Date(2024, 5, 22, 9, 5, 0).getTime() / 1000);

    expect(formatDate(sameYearTs, { showTime: true }, now)).toBe(
      getDateTimeFormatter("reflogDateTime", "en").format(sameYearTs * 1000),
    );
    expect(formatDate(sameYearTs, { showTime: true }, now)).not.toContain("2026");

    expect(formatDate(prevYearTs, { showTime: true }, now)).toBe(
      getDateTimeFormatter("dateTime", "en").format(prevYearTs * 1000),
    );
    expect(formatDate(prevYearTs, { showTime: true }, now)).toContain("2024");
  });

  it("evaluates the current-year boundary in the local timezone", () => {
    const localNewYearStart = new Date(2026, 0, 1, 0, 5, 0);
    const localPrevYearEnd = new Date(2025, 11, 31, 23, 55, 0);
    const now = new Date(2026, 0, 15, 12, 0, 0);

    expect(formatDate(Math.floor(localNewYearStart.getTime() / 1000), undefined, now)).not.toContain(
      "2026",
    );
    expect(formatDate(Math.floor(localPrevYearEnd.getTime() / 1000), undefined, now)).toContain(
      "2025",
    );
    expect(
      formatDate(Math.floor(localNewYearStart.getTime() / 1000), { showTime: true }, now),
    ).not.toContain("2026");
    expect(
      formatDate(Math.floor(localPrevYearEnd.getTime() / 1000), { showTime: true }, now),
    ).toContain("2025");
  });

  it("respects the active locale for both current-year and prior-year dates", async () => {
    await applyLocale("zh-CN");
    const now = new Date(2026, 5, 22, 12, 0, 0);
    const sameYearTs = Math.floor(new Date(2026, 5, 22, 9, 0, 0).getTime() / 1000);
    const prevYearTs = Math.floor(new Date(2024, 5, 22, 9, 0, 0).getTime() / 1000);

    expect(formatDate(sameYearTs, undefined, now)).toBe(
      getDateTimeFormatter("shortMonthDay", "zh-CN").format(sameYearTs * 1000),
    );
    expect(formatDate(sameYearTs, undefined, now)).not.toContain("2026");

    expect(formatDate(prevYearTs, undefined, now)).toBe(
      getDateTimeFormatter("mediumDate", "zh-CN").format(prevYearTs * 1000),
    );
    expect(formatDate(prevYearTs, undefined, now)).toContain("2024");

    expect(formatDate(sameYearTs, { showTime: true }, now)).toBe(
      getDateTimeFormatter("reflogDateTime", "zh-CN").format(sameYearTs * 1000),
    );
    expect(formatDate(prevYearTs, { showTime: true }, now)).toBe(
      getDateTimeFormatter("dateTime", "zh-CN").format(prevYearTs * 1000),
    );
  });

  it("forwards an explicit locale option without mutating the global active locale", () => {
    const now = new Date(2026, 5, 22, 12, 0, 0);
    const sameYearTs = Math.floor(new Date(2026, 5, 22, 9, 0, 0).getTime() / 1000);
    const prevYearTs = Math.floor(new Date(2024, 5, 22, 9, 0, 0).getTime() / 1000);

    expect(formatDate(sameYearTs, { locale: "zh-CN" }, now)).toBe(
      getDateTimeFormatter("shortMonthDay", "zh-CN").format(sameYearTs * 1000),
    );
    expect(formatDate(prevYearTs, { showTime: true, locale: "fr" }, now)).toBe(
      getDateTimeFormatter("dateTime", "fr").format(prevYearTs * 1000),
    );
    expect(formatDate(sameYearTs, { locale: "en" }, now)).toBe(
      getDateTimeFormatter("shortMonthDay", "en").format(sameYearTs * 1000),
    );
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
      expect(formatDate(timestamp, { showTime: true })).toBe("Invalid Date");
    }
  });
});

describe("formatFullDate", () => {
  it("formats valid timestamps (including Unix epoch 0) using the dateTime preset", () => {
    const sampleTs = Math.floor(new Date(2024, 5, 22, 14, 35, 0).getTime() / 1000);
    expect(formatFullDate(sampleTs)).toBe(
      getDateTimeFormatter("dateTime", "en").format(sampleTs * 1000),
    );
    expect(formatFullDate(0)).toBe(getDateTimeFormatter("dateTime", "en").format(0));
  });

  it("forwards an explicit locale argument when formatting full timestamps", () => {
    const sampleTs = Math.floor(new Date(2024, 5, 22, 14, 35, 0).getTime() / 1000);
    expect(formatFullDate(sampleTs, "zh-CN")).toBe(
      getDateTimeFormatter("dateTime", "zh-CN").format(sampleTs * 1000),
    );
    expect(formatFullDate(sampleTs, "de")).toBe(
      getDateTimeFormatter("dateTime", "de").format(sampleTs * 1000),
    );
  });

  it("returns undefined for out-of-range or non-finite timestamps", () => {
    for (const timestamp of [1e15, -1e15, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(formatFullDate(timestamp)).toBeUndefined();
    }
  });
});
