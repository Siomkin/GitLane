import { describe, expect, it } from "vitest";
import type { PrCheck } from "@/lib/api";
import { applyLocale } from "@/lib/i18n";
import { checkProgressLabel, checkStatusLabel, checkSummary, countChecks } from "./prChecks";

const check = (state: PrCheck["state"]): PrCheck => ({ name: state, state });

describe("prChecks", () => {
  it("reports passed checks as passed when others were skipped", () => {
    const summary = checkSummary(countChecks([check("pass"), check("skipped")]));
    expect(summary).toEqual({ tone: "pass", label: "All checks have passed" });
  });

  it("does not report a rollup with only skipped checks as passed", () => {
    const summary = checkSummary(countChecks([check("skipped")]));
    expect(summary).toEqual({ tone: "skipped", label: "1 check skipped" });
  });

  it("prioritizes failures and pending checks over skipped checks", () => {
    expect(checkSummary(countChecks([check("fail"), check("skipped")])).tone).toBe("fail");
    expect(checkSummary(countChecks([check("pending"), check("skipped")])).tone).toBe("pending");
  });

  it("treats an empty rollup as neutral, not passing", () => {
    expect(checkSummary(countChecks([]))).toEqual({ tone: "none", label: "No checks" });
  });

  it("still reports a fully-passing rollup as passed", () => {
    expect(checkSummary(countChecks([check("pass"), check("pass")]))).toEqual({
      tone: "pass",
      label: "All checks have passed",
    });
  });

  it("reports finished checks as progress over the total", () => {
    expect(
      checkProgressLabel(countChecks([check("pass"), check("skipped"), check("pending")])),
    ).toBe("2/3");
  });

  it("localizes check summary and status labels in zh-CN", async () => {
    await applyLocale("zh-CN");
    expect(checkSummary(countChecks([check("fail"), check("pass")])).label).toBe("1 项检查失败");
    expect(checkSummary(countChecks([check("pass")])).label).toBe("所有检查均已通过");
    expect(checkSummary(countChecks([])).label).toBe("暂无检查");
    expect(checkStatusLabel("pass")).toBe("已通过");
    expect(checkStatusLabel("fail")).toBe("失败");
  });
});
