import type { PrCheck } from "@/lib/api";
import { t } from "@/lib/i18n";

export interface PrCheckCounts {
  failed: number;
  pending: number;
  skipped: number;
  passed: number;
}

export type PrCheckTone = "pass" | "fail" | "pending" | "skipped" | "none";

export interface PrCheckSummary {
  tone: PrCheckTone;
  label: string;
}

export const countChecks = (checks: PrCheck[]): PrCheckCounts => ({
  failed: checks.filter((c) => c.state === "fail").length,
  pending: checks.filter((c) => c.state === "pending").length,
  skipped: checks.filter((c) => c.state === "skipped").length,
  passed: checks.filter((c) => c.state === "pass").length,
});

export const checkSummary = (counts: PrCheckCounts): PrCheckSummary => {
  if (counts.failed > 0) {
    return {
      tone: "fail",
      label: t("pulls:checks.summary.failing", { count: counts.failed }),
    };
  }
  if (counts.pending > 0) {
    return {
      tone: "pending",
      label: t("pulls:checks.summary.running", { count: counts.pending }),
    };
  }
  // Skipping is how CI leaves out jobs a change does not need, so it does not
  // take away from the ones that passed.
  if (counts.passed > 0) return { tone: "pass", label: t("pulls:checks.summary.passed") };
  if (counts.skipped > 0) {
    return {
      tone: "skipped",
      label: t("pulls:checks.summary.skipped", { count: counts.skipped }),
    };
  }
  // No checks at all (empty rollup: no configured CI, or commits predating it) is
  // neutral, not passing — don't imply CI ran and succeeded.
  return { tone: "none", label: t("pulls:checks.summary.none") };
};

export const checkProgressLabel = (counts: PrCheckCounts): string => {
  const total = counts.failed + counts.pending + counts.skipped + counts.passed;
  if (total === 0) return "0";
  const finished = counts.failed + counts.skipped + counts.passed;
  return `${finished}/${total}`;
};

const CHECK_STATUS_KEY = {
  pass: "pulls:checks.status.pass",
  fail: "pulls:checks.status.fail",
  pending: "pulls:checks.status.pending",
  skipped: "pulls:checks.status.skipped",
} as const satisfies Record<PrCheck["state"], string>;

export const checkStatusLabel = (state: PrCheck["state"]): string => t(CHECK_STATUS_KEY[state]);
