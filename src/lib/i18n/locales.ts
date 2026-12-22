// Supported locales, metadata, preference sanitization, and pure BCP 47 OS
// locale resolution. Declared here at the bottom of the import graph (`lib/`)
// so `store/ui/appearance.ts` and `hooks/useResolvedLanguage.ts` can depend on
// it without upward imports or cycles.

export const SUPPORTED_LOCALES = ["de", "en", "es", "fr", "ru", "ja", "zh-CN"] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export type LanguagePreference = "system" | SupportedLocale;

export const DEFAULT_LOCALE: SupportedLocale = "en";

export interface LocaleMetadata {
  readonly code: SupportedLocale;
  /** Native autonym shown in the Language selector so a user can always find their own language. */
  readonly nativeName: string;
  readonly englishName: string;
}

export const LOCALE_METADATA: readonly LocaleMetadata[] = [
  { code: "de", nativeName: "Deutsch", englishName: "German" },
  { code: "en", nativeName: "English", englishName: "English" },
  { code: "es", nativeName: "Español", englishName: "Spanish" },
  { code: "fr", nativeName: "Français", englishName: "French" },
  { code: "ru", nativeName: "Русский", englishName: "Russian" },
  { code: "ja", nativeName: "日本語", englishName: "Japanese" },
  { code: "zh-CN", nativeName: "简体中文", englishName: "Simplified Chinese" },
] as const;

const SUPPORTED_BY_LOWER = new Map<string, SupportedLocale>(
  SUPPORTED_LOCALES.map((locale) => [locale.toLowerCase(), locale]),
);

const TRADITIONAL_ZH_REGIONS = new Set(["tw", "hk", "mo"]);
const SIMPLIFIED_ZH_REGIONS = new Set(["cn", "sg"]);

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/**
 * Sanitize a persisted or untrusted language value. Any unrecognized string or
 * non-string degrades safely to `"system"` so corrupt storage never breaks launch.
 */
export function sanitizeLanguagePreference(value: unknown): LanguagePreference {
  if (value === "system") return "system";
  return isSupportedLocale(value) ? value : "system";
}

function readNavigatorLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    return navigator.languages;
  }
  return typeof navigator.language === "string" && navigator.language.length > 0
    ? [navigator.language]
    : [];
}

function matchLocaleTag(rawTag: string): SupportedLocale | null {
  const normalized = rawTag.trim().replace(/_/g, "-").toLowerCase();
  if (!normalized) return null;

  const exact = SUPPORTED_BY_LOWER.get(normalized);
  if (exact) return exact;

  const parts = normalized.split("-").filter(Boolean);
  const primary = parts[0];
  if (!primary) return null;

  if (primary === "zh") {
    const rest = parts.slice(1);
    if (rest.includes("hant")) {
      return SUPPORTED_BY_LOWER.get("zh-tw") ?? null;
    }
    if (rest.includes("hans")) {
      return SUPPORTED_BY_LOWER.get("zh-cn") ?? null;
    }
    if (rest.some((subtag) => TRADITIONAL_ZH_REGIONS.has(subtag))) {
      return SUPPORTED_BY_LOWER.get("zh-tw") ?? null;
    }
    if (rest.length === 0 || rest.some((subtag) => SIMPLIFIED_ZH_REGIONS.has(subtag))) {
      return SUPPORTED_BY_LOWER.get("zh-cn") ?? null;
    }
    return null;
  }

  return SUPPORTED_BY_LOWER.get(primary) ?? null;
}

/**
 * Resolve a stored language preference to a concrete shipped `SupportedLocale`.
 *
 * - Explicit supported locales are returned verbatim regardless of OS locale.
 * - `"system"` (or any invalid value) walks `navigatorLanguages` in priority
 *   order and falls back to `DEFAULT_LOCALE` (`"en"`).
 * - Traditional Chinese tags (`zh-TW`, `zh-HK`, `zh-MO`, `zh-Hant*`) never map
 *   to `"zh-CN"` while Traditional Chinese is unshipped.
 */
export function resolveLocale(
  preference: LanguagePreference,
  navigatorLanguages?: readonly string[] | null,
): SupportedLocale {
  if (isSupportedLocale(preference)) return preference;

  const candidates =
    navigatorLanguages === undefined ? readNavigatorLanguages() : (navigatorLanguages ?? []);

  for (const tag of candidates) {
    if (typeof tag !== "string") continue;
    const matched = matchLocaleTag(tag);
    if (matched) return matched;
  }

  return DEFAULT_LOCALE;
}
