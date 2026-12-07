import { getDateTimeFormatter } from "@/lib/i18n/format";

const MAX_DATE_MS = 8.64e15;

/** Compact "Jun 22" / "6月22日" date label shared by the commit and stash-context rows. */
export function formatDate(timestamp: number): string {
  const ms = timestamp * 1000;
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS
    ? getDateTimeFormatter("shortMonthDay").format(ms)
    : "Invalid Date";
}
