import { describe, expect, it } from "vitest";

import {
  DEFAULT_LOCALE,
  LOCALE_METADATA,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  resolveLocale,
  sanitizeLanguagePreference,
} from "./locales";

describe("locale registry", () => {
  it("exposes English and Simplified Chinese with native autonyms", () => {
    expect(DEFAULT_LOCALE).toBe("en");
    expect(SUPPORTED_LOCALES).toEqual(["en", "zh-CN"]);
    expect(LOCALE_METADATA.map((m) => [m.code, m.nativeName])).toEqual([
      ["en", "English"],
      ["zh-CN", "简体中文"],
    ]);
  });

  it("identifies supported locales accurately", () => {
    expect(isSupportedLocale("en")).toBe(true);
    expect(isSupportedLocale("zh-CN")).toBe(true);
    expect(isSupportedLocale("system")).toBe(false);
    expect(isSupportedLocale("zh-TW")).toBe(false);
    expect(isSupportedLocale(null)).toBe(false);
  });
});

describe("sanitizeLanguagePreference", () => {
  it("keeps valid preferences unchanged", () => {
    expect(sanitizeLanguagePreference("system")).toBe("system");
    expect(sanitizeLanguagePreference("en")).toBe("en");
    expect(sanitizeLanguagePreference("zh-CN")).toBe("zh-CN");
  });

  it("degrades unrecognized strings and non-strings safely to system", () => {
    expect(sanitizeLanguagePreference("xx-INVALID")).toBe("system");
    expect(sanitizeLanguagePreference("zh-TW")).toBe("system");
    expect(sanitizeLanguagePreference("")).toBe("system");
    expect(sanitizeLanguagePreference(42)).toBe("system");
    expect(sanitizeLanguagePreference(null)).toBe("system");
    expect(sanitizeLanguagePreference(undefined)).toBe("system");
    expect(sanitizeLanguagePreference({})).toBe("system");
  });
});

describe("resolveLocale", () => {
  it("returns explicit supported locales regardless of OS languages", () => {
    expect(resolveLocale("en", ["zh-CN", "zh-Hans-CN"])).toBe("en");
    expect(resolveLocale("zh-CN", ["en-US"])).toBe("zh-CN");
  });

  it("resolves Simplified Chinese BCP 47 variants to zh-CN", () => {
    expect(resolveLocale("system", ["zh-CN", "en-US"])).toBe("zh-CN");
    expect(resolveLocale("system", ["zh-Hans-CN", "en-US"])).toBe("zh-CN");
    expect(resolveLocale("system", ["zh-Hans", "en-US"])).toBe("zh-CN");
    expect(resolveLocale("system", ["zh-SG", "en-US"])).toBe("zh-CN");
    expect(resolveLocale("system", ["zh_cn"])).toBe("zh-CN");
    expect(resolveLocale("system", ["zh"])).toBe("zh-CN");
  });

  it("picks the first supported language in OS priority order", () => {
    expect(resolveLocale("system", ["ja-JP", "zh-CN", "en-US"])).toBe("zh-CN");
    expect(resolveLocale("system", ["fr-FR", "en-GB", "zh-CN"])).toBe("en");
  });

  it("never maps Traditional Chinese tags to zh-CN while zh-TW is unshipped", () => {
    expect(resolveLocale("system", ["zh-TW"])).toBe("en");
    expect(resolveLocale("system", ["zh-HK"])).toBe("en");
    expect(resolveLocale("system", ["zh-MO"])).toBe("en");
    expect(resolveLocale("system", ["zh-Hant"])).toBe("en");
    expect(resolveLocale("system", ["zh-Hant-TW", "en-US"])).toBe("en");
    expect(resolveLocale("system", ["zh-Hant-HK", "zh-CN"])).toBe("zh-CN");
  });

  it("falls back to English when only unsupported or empty languages are present", () => {
    expect(resolveLocale("system", ["fr-FR", "de-DE"])).toBe("en");
    expect(resolveLocale("system", [])).toBe("en");
    expect(resolveLocale("system", null)).toBe("en");
    expect(resolveLocale("system", ["  ", "zh-Latn"])).toBe("en");
  });

  it("treats corrupt runtime preferences like system", () => {
    expect(resolveLocale("xx-INVALID" as unknown as "system", ["zh-CN"])).toBe("zh-CN");
    expect(resolveLocale("xx-INVALID" as unknown as "system", ["fr-FR"])).toBe("en");
  });
});
