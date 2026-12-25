import i18next, { type i18n as I18nInstance, type ParseKeys } from "i18next";
import { initReactI18next } from "react-i18next";

import "./types";
import { en, I18N_NAMESPACES, type I18nNamespace, type LocaleCatalog } from "./en";
import { loadLocaleCatalog } from "./loaders";
import { DEFAULT_LOCALE, isSupportedLocale, type SupportedLocale } from "./locales";
import { registerLocaleReset } from "./testReset";

export const i18n: I18nInstance = i18next.createInstance();

// Initialize synchronously with the bundled English catalog so first paint and
// tests never flash raw translation keys or depend on async startup.
void i18n.use(initReactI18next).init({
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  defaultNS: "common",
  ns: [...I18N_NAMESPACES],
  resources: { en },
  interpolation: { escapeValue: false },
  returnNull: false,
  returnEmptyString: false,
  initAsync: false,
});

const loadedLocales = new Set<SupportedLocale>([DEFAULT_LOCALE]);
let applyToken = 0;

function syncDocumentLang(locale: SupportedLocale): void {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = locale;
  }
}

function registerCatalog(locale: SupportedLocale, catalog: LocaleCatalog): void {
  for (const ns of I18N_NAMESPACES) {
    i18n.addResourceBundle(locale, ns, catalog[ns], true, true);
  }
  loadedLocales.add(locale);
}

/** Return the currently active concrete locale (always a shipped `SupportedLocale`). */
export function getActiveLocale(): SupportedLocale {
  const current = i18n.resolvedLanguage ?? i18n.language;
  return isSupportedLocale(current) ? current : DEFAULT_LOCALE;
}

/**
 * Switch the active interface locale, lazily loading its catalog chunk if
 * needed, and synchronize `<html lang>`.
 *
 * Uses a monotonic sequence token so rapid toggles drop stale async loads
 * instead of overwriting a newer choice. If a non-English chunk fails to load,
 * degrades cleanly to English without throwing.
 */
export async function applyLocale(locale: SupportedLocale): Promise<SupportedLocale> {
  const token = ++applyToken;

  if (!loadedLocales.has(locale)) {
    try {
      const catalog = await loadLocaleCatalog(locale);
      if (token !== applyToken) return getActiveLocale();
      registerCatalog(locale, catalog);
    } catch {
      if (token !== applyToken) return getActiveLocale();
      await i18n.changeLanguage(DEFAULT_LOCALE);
      syncDocumentLang(DEFAULT_LOCALE);
      return DEFAULT_LOCALE;
    }
  }

  if (token !== applyToken) return getActiveLocale();
  await i18n.changeLanguage(locale);
  if (token !== applyToken) return getActiveLocale();

  syncDocumentLang(locale);
  return locale;
}

/**
 * Synchronously reset the active locale back to `"en"` (cancelling any
 * in-flight async `applyLocale` call). Used by test harness `afterEach` hooks
 * so switched locales never leak across tests.
 */
export function resetToDefaultLocale(): void {
  applyToken += 1;
  if (i18n.language !== DEFAULT_LOCALE) {
    void i18n.changeLanguage(DEFAULT_LOCALE);
  }
  syncDocumentLang(DEFAULT_LOCALE);
}

registerLocaleReset(resetToDefaultLocale);

/** Reset loaded-locale cache for a non-English locale (test helper). */
export function unloadLocaleForTests(locale: Exclude<SupportedLocale, "en">): void {
  for (const ns of I18N_NAMESPACES) {
    i18n.removeResourceBundle(locale, ns);
  }
  loadedLocales.delete(locale);
}

export const t: typeof i18n.t = i18n.t.bind(i18n);

/** Namespaced i18n key (`"<ns>:<key>"`), compile-time checked against `en`. */
export type NamespacedKey = {
  [N in I18nNamespace]: `${N}:${ParseKeys<N>}`;
}[I18nNamespace];

/** Serializable descriptor for app-owned copy resolved at render time. */
export interface LocalizedText {
  readonly key: NamespacedKey;
  readonly params?: Record<string, unknown>;
}

/** App-owned copy passed as a static string or a render-time `LocalizedText`
 * descriptor so modals and async previews resolve against the active locale
 * instead of freezing the language at invocation time. */
export type ResolvableText = string | LocalizedText;

function isLocalizedText(value: unknown): value is LocalizedText {
  return (
    typeof value === "object" &&
    value !== null &&
    "key" in value &&
    typeof (value as { key: unknown }).key === "string"
  );
}

export function localized(key: NamespacedKey, params?: Record<string, unknown>): LocalizedText {
  return params ? { key, params } : { key };
}

export function resolveText(value: ResolvableText): string {
  if (typeof value === "string") return value;
  if (!value.params) return String(i18n.t(value.key as never));
  const resolved: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value.params)) {
    resolved[k] = isLocalizedText(v) ? resolveText(v) : v;
  }
  return String(i18n.t(value.key as never, resolved as never));
}
