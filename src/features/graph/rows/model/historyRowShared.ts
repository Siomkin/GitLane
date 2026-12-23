import { getDateTimeFormatter } from "@/lib/i18n/format";
import type { SupportedLocale } from "@/lib/i18n/locales";

const MAX_DATE_MS = 8.64e15;

function toValidDateMs(timestamp: number): number | null {
  const ms = timestamp * 1000;
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS ? ms : null;
}

export interface FormatDateOptions {
  showTime?: boolean;
  locale?: SupportedLocale;
}

/** Date label shared by commit and stash-context rows: compact "Jun 22" / "6月22日"
 * for the current local year, and year-bearing "Jun 22, 2024" / "2024年6月22日"
 * for any other year. When `showTime` is enabled, includes localized hour and minute. */
export function formatDate(
  timestamp: number,
  options?: FormatDateOptions,
  now: Date = new Date(),
): string {
  const ms = toValidDateMs(timestamp);
  if (ms === null) return "Invalid Date";
  const sameYear = new Date(ms).getFullYear() === now.getFullYear();
  const showTime = options?.showTime ?? false;
  const preset = showTime
    ? sameYear
      ? "reflogDateTime"
      : "dateTime"
    : sameYear
      ? "shortMonthDay"
      : "mediumDate";
  return getDateTimeFormatter(preset, options?.locale).format(ms);
}

/** Full localized commit timestamp (date + HH:MM) for hover cards and native
 * date-cell tooltips. Returns `undefined` for out-of-range or non-finite values. */
export function formatFullDate(timestamp: number, locale?: SupportedLocale): string | undefined {
  const ms = toValidDateMs(timestamp);
  if (ms === null) return undefined;
  return getDateTimeFormatter("dateTime", locale).format(ms);
}
