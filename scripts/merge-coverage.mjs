// Merges Istanbul `coverage-final.json` files produced by sharded Vitest runs
// into a single `coverage/coverage-summary.json` for `scripts/check-coverage.mjs`.
//
// Each Vitest shard runs `getCoverageMapForUncoveredFiles`, so a file mocked to
// an empty module in shard A (0 statements -> 100% in Istanbul) appears as an
// all-zero uncovered stub in shard B. Keeping empty-module entries over pure
// zero-hit stubs matches unsharded Vitest while preserving genuine 0% files
// (all-zero across every shard).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

import { createCoverageMap } from "@vitest/istanbul-lib-coverage";

const DEFAULT_OUTPUT = "coverage/coverage-summary.json";

function hasAnyHit(entry) {
  for (const count of Object.values(entry.s ?? {})) {
    if (count > 0) return true;
  }
  for (const count of Object.values(entry.f ?? {})) {
    if (count > 0) return true;
  }
  for (const counts of Object.values(entry.b ?? {})) {
    if (Array.isArray(counts) && counts.some((c) => c > 0)) return true;
  }
  return false;
}

function isEmptyEntry(entry) {
  return (
    Object.keys(entry.s ?? {}).length === 0 &&
    Object.keys(entry.f ?? {}).length === 0 &&
    Object.keys(entry.b ?? {}).length === 0
  );
}

/** Normalize an absolute runner path (Linux/macOS/Windows) to a repo-relative key. */
export function normalizePath(filePath, root) {
  const posix = filePath.split("\\").join("/");
  const rel = relative(root, filePath).split("\\").join("/");
  if (!rel.startsWith("..") && !rel.startsWith("/")) return rel;
  const idx = posix.indexOf("/src/");
  if (idx !== -1) return posix.slice(idx + 1);
  return posix;
}

/**
 * Merge parsed `coverage-final.json` objects into a `coverage-summary.json` object
 * keyed by absolute paths under `root` (matching Vitest's native json-summary).
 */
export function mergeCoverageReports(reports, root = process.cwd()) {
  const byFile = new Map();
  for (const report of reports) {
    for (const [rawPath, entry] of Object.entries(report)) {
      const rel = normalizePath(rawPath, root);
      const abs = resolve(root, rel);
      const normalized = { ...entry, path: abs };
      const list = byFile.get(abs);
      if (list) list.push(normalized);
      else byFile.set(abs, [normalized]);
    }
  }

  const merged = createCoverageMap({});
  for (const [abs, entries] of byFile.entries()) {
    const anyHit = entries.some(hasAnyHit);
    const empty = entries.find(isEmptyEntry);
    if (!anyHit && empty) {
      merged.addFileCoverage(empty);
      continue;
    }
    const nonEmpty = entries.filter((e) => !isEmptyEntry(e));
    for (const entry of nonEmpty.length ? nonEmpty : entries) {
      merged.merge({ [abs]: entry });
    }
  }

  const summary = { total: merged.getCoverageSummary().toJSON() };
  for (const file of merged.files()) {
    summary[file] = merged.fileCoverageFor(file).toSummary().toJSON();
  }
  return summary;
}

if (process.argv[1]?.endsWith("merge-coverage.mjs")) main();

function main() {
  const args = process.argv.slice(2);
  let output = DEFAULT_OUTPUT;
  const inputs = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out" && args[i + 1]) {
      output = args[++i];
    } else {
      inputs.push(args[i]);
    }
  }
  if (!inputs.length) {
    console.error("Usage: node scripts/merge-coverage.mjs [--out <path>] <coverage-final.json...>");
    process.exit(1);
  }
  const reports = inputs.map((file) => JSON.parse(readFileSync(file, "utf8")));
  const summary = mergeCoverageReports(reports);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(summary));
  console.log(`Merged ${inputs.length} coverage report(s) -> ${output} (${Object.keys(summary).length - 1} files).`);
}
