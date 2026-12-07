import { afterEach, describe, expect, it, vi } from "vitest";

import {
  applyLocale,
  getActiveLocale,
  i18n,
  resetToDefaultLocale,
  t,
  unloadLocaleForTests,
} from "./instance";
import { LOCALE_LOADERS } from "./loaders";
import type { LocaleCatalog } from "./en";
import { zhCN } from "./locales/zh-CN/index";

describe("i18n instance", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetToDefaultLocale();
  });

  it("initializes synchronously in English with bundled namespaces", () => {
    expect(i18n.isInitialized).toBe(true);
    expect(getActiveLocale()).toBe("en");
    expect(t("actions.cancel")).toBe("Cancel");
    expect(t("chrome:rootError.reload")).toBe("Reload");
    expect(t("chrome:rootError.message", { message: "boom" })).toBe("GitLane hit an error.\nboom");
  });

  it("loads zh-CN lazily, switches translations, and updates document.documentElement.lang", async () => {
    const active = await applyLocale("zh-CN");

    expect(active).toBe("zh-CN");
    expect(getActiveLocale()).toBe("zh-CN");
    expect(document.documentElement.lang).toBe("zh-CN");
    expect(t("actions.cancel")).toBe("取消");
    expect(t("chrome:rootError.reload")).toBe("重新加载");
    expect(t("chrome:rootError.message", { message: "boom" })).toBe("GitLane 遇到了错误。\nboom");

    const back = await applyLocale("en");
    expect(back).toBe("en");
    expect(getActiveLocale()).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(t("actions.cancel")).toBe("Cancel");
  });

  it("falls back to English when a key is missing in the active non-English locale", async () => {
    await applyLocale("zh-CN");
    i18n.addResource("en", "common", "testFallbackKey", "English only value");

    try {
      expect(i18n.t("common:testFallbackKey" as never)).toBe("English only value");
    } finally {
      // Remove the injected test key cleanly.
      const bundle = i18n.getResourceBundle("en", "common") as Record<string, unknown>;
      delete bundle.testFallbackKey;
    }
  });

  it("drops stale async locale loads when a newer applyLocale call supersedes them", async () => {
    unloadLocaleForTests("zh-CN");

    let resolveSlowLoad: (catalog: LocaleCatalog) => void = () => {};
    vi.spyOn(LOCALE_LOADERS, "zh-CN").mockImplementation(
      () =>
        new Promise<LocaleCatalog>((resolve) => {
          resolveSlowLoad = resolve;
        }),
    );

    const slowSwitch = applyLocale("zh-CN");
    const fastBackToEn = applyLocale("en");

    expect(await fastBackToEn).toBe("en");
    expect(getActiveLocale()).toBe("en");
    expect(document.documentElement.lang).toBe("en");

    resolveSlowLoad(zhCN);
    expect(await slowSwitch).toBe("en");
    expect(getActiveLocale()).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });

  it("degrades cleanly to English without throwing if a locale chunk fails to load", async () => {
    unloadLocaleForTests("zh-CN");
    vi.spyOn(LOCALE_LOADERS, "zh-CN").mockRejectedValue(new Error("chunk failed"));

    const active = await applyLocale("zh-CN");

    expect(active).toBe("en");
    expect(getActiveLocale()).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(t("actions.cancel")).toBe("Cancel");
  });
});
