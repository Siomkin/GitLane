// The one relative-age rule: the same unit boundaries (a month is 30 days, a
// year 12 of them) for every "x ago" label — commit lists, file history, blame,
// PR lists — so the same age never reads differently across panes.

import { getActiveLocale, i18n, type SupportedLocale } from "@/lib/i18n";

const UNITS = [
  { seconds: 365 * 86400, short: "y", long: "year" },
  { seconds: 30 * 86400, short: "mo", long: "month" },
  { seconds: 86400, short: "d", long: "day" },
  { seconds: 3600, short: "h", long: "hour" },
  { seconds: 60, short: "m", long: "minute" },
] as const;

export type RelativeTimeUnit = (typeof UNITS)[number]["long"];

/** The largest whole unit in `seconds` (≥ 60), e.g. `{ value: 2, unit: DAY }`. */
export function ageParts(seconds: number): { value: number; short: string; long: RelativeTimeUnit } {
  const unit = UNITS.find((u) => seconds >= u.seconds) ?? UNITS[UNITS.length - 1];
  return { value: Math.floor(seconds / unit.seconds), short: unit.short, long: unit.long };
}

/** "x ago" from a unix-seconds timestamp: "2d ago", or with `long`
 * "2 days ago". "just now" under a minute (and for a future timestamp); ""
 * for a missing one. Formats in the active UI locale unless `locale` is passed. */
export function relativeTime(
  unixSeconds: number,
  {
    long = false,
    now = Date.now(),
    locale,
  }: { long?: boolean; now?: number; locale?: SupportedLocale } = {},
): string {
  if (!unixSeconds) return "";
  const lng = locale ?? getActiveLocale();
  const diff = Math.max(0, now / 1000 - unixSeconds);
  if (diff < 60) return i18n.t("common:relativeTime.justNow", { lng });
  const { value, long: unit } = ageParts(diff);
  return long
    ? i18n.t(`common:relativeTime.long.${unit}`, { count: value, lng })
    : i18n.t(`common:relativeTime.short.${unit}`, { count: value, lng });
}
