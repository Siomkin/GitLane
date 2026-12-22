import { en, type LocaleCatalog } from "./en";
import type { SupportedLocale } from "./locales";

export type LazyLocale = Exclude<SupportedLocale, "en">;

export type LocaleLoader = () => Promise<LocaleCatalog>;

/**
 * Lazy Vite dynamic-import loaders for non-English locales. Each locale barrel
 * bundles all 12 namespaces into a single on-demand chunk so English startup
 * pays zero non-English catalog weight.
 */
export const LOCALE_LOADERS: Record<LazyLocale, LocaleLoader> = {
  "zh-CN": async () => (await import("./locales/zh-CN/index")).zhCN,
  es: async () => (await import("./locales/es/index")).es,
  fr: async () => (await import("./locales/fr/index")).fr,
  de: async () => (await import("./locales/de/index")).de,
  ru: async () => (await import("./locales/ru/index")).ru,
  ja: async () => (await import("./locales/ja/index")).ja,
};

export async function loadLocaleCatalog(locale: SupportedLocale): Promise<LocaleCatalog> {
  if (locale === "en") return en;
  return LOCALE_LOADERS[locale]();
}
