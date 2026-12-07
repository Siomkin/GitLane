import type { ReflogEntry } from "@/lib/api";
import { formatUnixDate } from "@/lib/i18n/format";

export const reflogLabel = (entry: ReflogEntry) =>
  entry.shortSelector || entry.selector || entry.refName || entry.shortOid;

export const reflogTime = (entry: ReflogEntry) =>
  formatUnixDate(entry.timestamp, "reflogDateTime");

export const recoveryBranchName = (entry: ReflogEntry) => {
  const base = (entry.refName || "head")
    .replace(/^refs\/heads\//, "")
    .replace(/[^\w./-]+/g, "-")
    // Trim leading/trailing slashes AND dashes so the suffix can't produce an
    // invalid ref like `recovery/-foo` or an empty `recovery/`.
    .replace(/^[/-]+|[/-]+$/g, "");
  return `recovery/${base || entry.shortOid}`;
};
