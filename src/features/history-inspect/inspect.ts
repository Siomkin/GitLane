// Pure, framework-free helpers shared by the history-inspection views
// (file history, blame, compare). No React, no store, no IPC.

import { LANE_COLORS } from "@/features/graph/palette";
import { i18n } from "@/lib/i18n";

type ShortAgeUnit = "y" | "mo" | "wk" | "d" | "h" | "m";

/** Very compact relative age for the dense blame gutter ("2d", "3wk"). */
export function shortAge(unixSeconds: number): string {
  if (!unixSeconds) return "";
  const diff = Date.now() / 1000 - unixSeconds;
  const units: [number, ShortAgeUnit][] = [
    [31557600, "y"],
    [2629800, "mo"],
    [604800, "wk"],
    [86400, "d"],
    [3600, "h"],
    [60, "m"],
  ];
  for (const [secs, unit] of units) {
    if (diff >= secs) return i18n.t(`review:blame.shortAge.${unit}`, { count: Math.floor(diff / secs) });
  }
  return i18n.t("review:blame.shortAge.now");
}

/** Deterministic lane color for an oid, so blame runs read like graph lanes. */
export function oidColor(oid: string): string {
  let hash = 0;
  for (let i = 0; i < oid.length; i++) hash = (hash * 31 + oid.charCodeAt(i)) >>> 0;
  return LANE_COLORS[hash % LANE_COLORS.length]!;
}
