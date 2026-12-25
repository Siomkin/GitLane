import { describe, expect, it } from "vitest";

import { lineCoverage } from "./check-coverage.mjs";
import { mergeCoverageReports, normalizePath } from "./merge-coverage.mjs";

const fileEntry = (path: string, s: Record<string, number>) => {
  const statementMap = Object.fromEntries(
    Object.keys(s).map((id, i) => [
      id,
      { start: { line: i + 1, column: 0 }, end: { line: i + 1, column: 10 } },
    ]),
  );
  return { path, statementMap, fnMap: {}, branchMap: {}, s, f: {}, b: {} };
};

describe("normalizePath", () => {
  it("strips different runner workspace prefixes down to src/...", () => {
    expect(normalizePath("/home/runner/work/repo/repo/src/a.ts", "/workspace")).toBe("src/a.ts");
    expect(normalizePath("/workspace/src/b.ts", "/workspace")).toBe("src/b.ts");
  });
});

describe("mergeCoverageReports", () => {
  it("sums line hits across shards for partially covered files", () => {
    const r1 = { "/r1/src/foo.ts": fileEntry("/r1/src/foo.ts", { "0": 1, "1": 0 }) };
    const r2 = { "/r2/src/foo.ts": fileEntry("/r2/src/foo.ts", { "0": 0, "1": 3 }) };

    const summary = mergeCoverageReports([r1, r2], "/repo");
    expect(lineCoverage(summary, "/repo")).toEqual({ "src/foo.ts": 100 });
  });

  it("keeps genuinely uncovered files at 0%", () => {
    const r1 = { "/r1/src/dead.ts": fileEntry("/r1/src/dead.ts", { "0": 0, "1": 0 }) };
    const r2 = { "/r2/src/dead.ts": fileEntry("/r2/src/dead.ts", { "0": 0, "1": 0 }) };

    const summary = mergeCoverageReports([r1, r2], "/repo");
    expect(lineCoverage(summary, "/repo")).toEqual({ "src/dead.ts": 0 });
  });

  it("prefers an empty mocked module entry over another shard's uncovered zero stub", () => {
    const r1 = { "/r1/src/mocked.ts": fileEntry("/r1/src/mocked.ts", { "0": 0, "1": 0 }) };
    const r2 = { "/r2/src/mocked.ts": fileEntry("/r2/src/mocked.ts", {}) };

    const summary = mergeCoverageReports([r1, r2], "/repo");
    expect(lineCoverage(summary, "/repo")).toEqual({ "src/mocked.ts": 100 });
  });
});
