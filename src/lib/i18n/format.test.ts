import { afterEach, describe, expect, it } from "vitest";

import {
  formatDate,
  formatNumber,
  formatUnixDate,
  getCustomDateTimeFormatter,
  getDateTimeFormatter,
  getNumberFormatter,
} from "./format";
import { applyLocale, resetToDefaultLocale } from "./instance";

describe("i18n Intl formatting helpers", () => {
  afterEach(() => {
    resetToDefaultLocale();
  });

  it("caches Intl.DateTimeFormat and Intl.NumberFormat instances per locale and preset", () => {
    expect(getDateTimeFormatter("shortMonthDay", "en")).toBe(
      getDateTimeFormatter("shortMonthDay", "en"),
    );
    expect(getDateTimeFormatter("shortMonthDay", "en")).not.toBe(
      getDateTimeFormatter("shortMonthDay", "zh-CN"),
    );
    expect(getDateTimeFormatter("shortMonthDay", "en")).not.toBe(
      getDateTimeFormatter("mediumDate", "en"),
    );

    expect(getCustomDateTimeFormatter({ month: "long", year: "numeric" }, "en")).toBe(
      getCustomDateTimeFormatter({ year: "numeric", month: "long" }, "en"),
    );

    expect(getNumberFormatter(undefined, "en")).toBe(getNumberFormatter(undefined, "en"));
    expect(getNumberFormatter(undefined, "en")).not.toBe(getNumberFormatter(undefined, "zh-CN"));
    expect(
      getNumberFormatter({ maximumFractionDigits: 1, style: "percent" }, "en"),
    ).toBe(getNumberFormatter({ style: "percent", maximumFractionDigits: 1 }, "en"));
  });

  it("formats dates and numbers using the active locale by default", async () => {
    const sampleDate = new Date("2026-06-22T14:30:00Z");
    const enDate = formatDate(sampleDate, "mediumDate");
    expect(enDate).toBe(
      new Intl.DateTimeFormat("en", { year: "numeric", month: "short", day: "numeric" }).format(
        sampleDate,
      ),
    );
    expect(formatNumber(1234567)).toBe(new Intl.NumberFormat("en").format(1234567));

    await applyLocale("zh-CN");
    const zhDate = formatDate(sampleDate, "mediumDate");
    expect(zhDate).toBe(
      new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "short", day: "numeric" }).format(
        sampleDate,
      ),
    );
    expect(zhDate).not.toBe(enDate);
    expect(formatNumber(1234567)).toBe(new Intl.NumberFormat("zh-CN").format(1234567));

    await applyLocale("ja");
    expect(formatDate(sampleDate, "mediumDate")).toBe("2026年6月22日");
  });

  it("formats unix timestamps and returns empty string for invalid or zero inputs", () => {
    const unixSeconds = Math.floor(new Date("2026-06-22T14:30:00Z").getTime() / 1000);
    expect(formatUnixDate(unixSeconds, "shortMonthDay", "en")).toBe(
      getDateTimeFormatter("shortMonthDay", "en").format(new Date(unixSeconds * 1000)),
    );
    expect(formatUnixDate(0)).toBe("");
    expect(formatDate("not-a-date")).toBe("");
  });
});
