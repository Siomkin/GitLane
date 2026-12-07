import { getActiveLocale } from "./instance";
import type { SupportedLocale } from "./locales";

export const DATE_FORMAT_PRESETS = {
  /** Compact "Jun 22" / "6月22日" date label for commit and stash rows. */
  shortMonthDay: { month: "short", day: "2-digit" },
  /** Release-note date label: "Jun 22, 2026" / "2026年6月22日". */
  mediumDate: { year: "numeric", month: "short", day: "numeric" },
  /** Reflog timestamp: month, day, hour, minute. */
  reflogDateTime: { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
  /** Full commit timestamp with date and time. */
  dateTime: {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export type DateFormatPreset = keyof typeof DATE_FORMAT_PRESETS;

const dateFormatCache = new Map<string, Intl.DateTimeFormat>();
const numberFormatCache = new Map<string, Intl.NumberFormat>();

function stableOptionsKey(options?: object): string {
  if (!options) return "";
  const entries = Object.entries(options)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(entries);
}

/** Return a cached `Intl.DateTimeFormat` for `(locale, preset)`. */
export function getDateTimeFormatter(
  preset: DateFormatPreset,
  locale: SupportedLocale = getActiveLocale(),
): Intl.DateTimeFormat {
  const key = `${locale}:preset:${preset}`;
  let formatter = dateFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, DATE_FORMAT_PRESETS[preset]);
    dateFormatCache.set(key, formatter);
  }
  return formatter;
}

/** Return a cached `Intl.DateTimeFormat` for arbitrary `Intl.DateTimeFormatOptions`. */
export function getCustomDateTimeFormatter(
  options: Intl.DateTimeFormatOptions,
  locale: SupportedLocale = getActiveLocale(),
): Intl.DateTimeFormat {
  const key = `${locale}:opts:${stableOptionsKey(options)}`;
  let formatter = dateFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    dateFormatCache.set(key, formatter);
  }
  return formatter;
}

/** Return a cached `Intl.NumberFormat` for `(locale, options)`. */
export function getNumberFormatter(
  options?: Intl.NumberFormatOptions,
  locale: SupportedLocale = getActiveLocale(),
): Intl.NumberFormat {
  const key = `${locale}:${stableOptionsKey(options)}`;
  let formatter = numberFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, options);
    numberFormatCache.set(key, formatter);
  }
  return formatter;
}

/** Format a `Date`, epoch-ms number, or ISO string using a named preset. Returns `""` on invalid dates. */
export function formatDate(
  value: Date | number | string,
  preset: DateFormatPreset = "mediumDate",
  locale: SupportedLocale = getActiveLocale(),
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return getDateTimeFormatter(preset, locale).format(date);
}

/** Format a unix-seconds timestamp using a named preset. Returns `""` for falsy/invalid timestamps. */
export function formatUnixDate(
  unixSeconds: number,
  preset: DateFormatPreset = "shortMonthDay",
  locale: SupportedLocale = getActiveLocale(),
): string {
  if (!unixSeconds) return "";
  return formatDate(unixSeconds * 1000, preset, locale);
}

/** Format a numeric count using the active (or specified) locale. */
export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  locale: SupportedLocale = getActiveLocale(),
): string {
  return getNumberFormatter(options, locale).format(value);
}
