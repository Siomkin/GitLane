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
  it("exposes all shipped locales ordered alphabetically by native autonym", () => {
    expect(DEFAULT_LOCALE).toBe("en");
    expect(SUPPORTED_LOCALES).toEqual(["de", "en", "es", "fr", "ru", "ja", "zh-CN"]);
    expect(LOCALE_METADATA.map((m) => [m.code, m.nativeName, m.englishName])).toEqual([
      ["de", "Deutsch", "German"],
      ["en", "English", "English"],
      ["es", "Español", "Spanish"],
      ["fr", "Français", "French"],
      ["ru", "Русский", "Russian"],
      ["ja", "日本語", "Japanese"],
      ["zh-CN", "简体中文", "Simplified Chinese"],
    ]);

    const nativeNames = LOCALE_METADATA.map((m) => m.nativeName);
    const sortedNativeNames = [...nativeNames].sort((a, b) => a.localeCompare(b, "en"));
    expect(nativeNames).toEqual(sortedNativeNames);
  });

  it("identifies supported locales accurately", () => {
    expect(isSupportedLocale("en")).toBe(true);
    expect(isSupportedLocale("zh-CN")).toBe(true);
    expect(isSupportedLocale("es")).toBe(true);
    expect(isSupportedLocale("fr")).toBe(true);
    expect(isSupportedLocale("de")).toBe(true);
    expect(isSupportedLocale("ru")).toBe(true);
    expect(isSupportedLocale("ja")).toBe(true);
    expect(isSupportedLocale("system")).toBe(false);
    expect(isSupportedLocale("zh-TW")).toBe(false);
    expect(isSupportedLocale("ko")).toBe(false);
    expect(isSupportedLocale(null)).toBe(false);
  });
});

describe("sanitizeLanguagePreference", () => {
  it("keeps valid preferences unchanged", () => {
    expect(sanitizeLanguagePreference("system")).toBe("system");
    expect(sanitizeLanguagePreference("en")).toBe("en");
    expect(sanitizeLanguagePreference("zh-CN")).toBe("zh-CN");
    expect(sanitizeLanguagePreference("es")).toBe("es");
    expect(sanitizeLanguagePreference("fr")).toBe("fr");
    expect(sanitizeLanguagePreference("de")).toBe("de");
    expect(sanitizeLanguagePreference("ru")).toBe("ru");
    expect(sanitizeLanguagePreference("ja")).toBe("ja");
  });

  it("degrades unrecognized strings and non-strings safely to system", () => {
    expect(sanitizeLanguagePreference("xx-INVALID")).toBe("system");
    expect(sanitizeLanguagePreference("zh-TW")).toBe("system");
    expect(sanitizeLanguagePreference("ja-JP")).toBe("system");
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
    expect(resolveLocale("es", ["en-US"])).toBe("es");
    expect(resolveLocale("fr", ["de-DE"])).toBe("fr");
    expect(resolveLocale("de", ["ru-RU"])).toBe("de");
    expect(resolveLocale("ru", ["es-MX"])).toBe("ru");
    expect(resolveLocale("ja", ["en-US"])).toBe("ja");
  });

  it("resolves Simplified Chinese BCP 47 variants to zh-CN", () => {
    expect(resolveLocale("system", ["zh-CN", "en-US"])).toBe("zh-CN");
    expect(resolveLocale("system", ["zh-Hans-CN", "en-US"])).toBe("zh-CN");
    expect(resolveLocale("system", ["zh-Hans", "en-US"])).toBe("zh-CN");
    expect(resolveLocale("system", ["zh-SG", "en-US"])).toBe("zh-CN");
    expect(resolveLocale("system", ["zh_cn"])).toBe("zh-CN");
    expect(resolveLocale("system", ["zh"])).toBe("zh-CN");
  });

  it("resolves es, fr, de, ru, and ja regional BCP 47 variants via primary subtag", () => {
    expect(resolveLocale("system", ["es-MX", "en-US"])).toBe("es");
    expect(resolveLocale("system", ["es-ES"])).toBe("es");
    expect(resolveLocale("system", ["es_AR"])).toBe("es");
    expect(resolveLocale("system", ["fr-CA", "en-US"])).toBe("fr");
    expect(resolveLocale("system", ["fr-FR"])).toBe("fr");
    expect(resolveLocale("system", ["de-AT", "en-US"])).toBe("de");
    expect(resolveLocale("system", ["de-DE"])).toBe("de");
    expect(resolveLocale("system", ["de-CH"])).toBe("de");
    expect(resolveLocale("system", ["ru-RU", "en-US"])).toBe("ru");
    expect(resolveLocale("system", ["ru_RU"])).toBe("ru");
    expect(resolveLocale("system", ["ja-JP", "en-US"])).toBe("ja");
    expect(resolveLocale("system", ["ja_JP"])).toBe("ja");
    expect(resolveLocale("system", ["ja"])).toBe("ja");
  });

  it("picks the first supported language in OS priority order", () => {
    expect(resolveLocale("system", ["ja-JP", "zh-CN", "en-US"])).toBe("ja");
    expect(resolveLocale("system", ["ko-KR", "zh-CN", "en-US"])).toBe("zh-CN");
    expect(resolveLocale("system", ["ko-KR", "en-GB", "zh-CN"])).toBe("en");
    expect(resolveLocale("system", ["pt-BR", "fr-CA", "de-DE"])).toBe("fr");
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
    expect(resolveLocale("system", ["vi-VN", "ko-KR", "pt-BR"])).toBe("en");
    expect(resolveLocale("system", [])).toBe("en");
    expect(resolveLocale("system", null)).toBe("en");
    expect(resolveLocale("system", ["  ", "zh-Latn"])).toBe("en");
  });

  it("treats corrupt runtime preferences like system", () => {
    expect(resolveLocale("xx-INVALID" as unknown as "system", ["zh-CN"])).toBe("zh-CN");
    expect(resolveLocale("xx-INVALID" as unknown as "system", ["de-AT"])).toBe("de");
    expect(resolveLocale("xx-INVALID" as unknown as "system", ["ko-KR"])).toBe("en");
  });
});
