const MAX_DATE_MS = 8.64e15;

const SHORT_DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "2-digit",
});

/** Compact "Jun 22" date label shared by the commit and stash-context rows. */
export function formatDate(timestamp: number) {
  const ms = timestamp * 1000;
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS
    ? SHORT_DATE_FORMAT.format(ms)
    : "Invalid Date";
}
