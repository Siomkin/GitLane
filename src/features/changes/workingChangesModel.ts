// Pure sorting and Tracked/Untracked partitioning for the Working Changes
// inspector. Kept React- and store-free so ordering and partial-stage rules
// have a direct unit-test boundary.

import { basename } from "@/lib/paths";
import { FileListSort } from "@/lib/ui";
import type { IncludeRow } from "./includeList";

/** Deterministic UTF-16 code-unit path order, matching `deriveReviewRows`. */
export function comparePathUtf16(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Return a fresh copy sorted by full repo-relative path (`Path`) or by
 * case-insensitive file basename with UTF-16 full-path tie-breaking (`Name`). */
export function sortChangedFiles<T extends { path: string }>(
  files: readonly T[],
  sort: FileListSort,
): T[] {
  const copy = [...files];
  if (sort === FileListSort.Name) {
    copy.sort((a, b) => {
      const byName = basename(a.path).localeCompare(basename(b.path), undefined, {
        sensitivity: "base",
      });
      return byName !== 0 ? byName : comparePathUtf16(a.path, b.path);
    });
    return copy;
  }
  copy.sort((a, b) => comparePathUtf16(a.path, b.path));
  return copy;
}

/** Partition deduplicated `IncludeRow`s into **Tracked** and **Untracked**.
 * Only a purely untracked path (`status === "U"` with no staged entry, so
 * `checked === false`) belongs in Untracked; a staged deletion paired with an
 * untracked recreation has `checked === "mixed"` and stays in Tracked so both
 * diffs remain reachable from one row. */
export function splitTrackedUntracked(rows: readonly IncludeRow[]): {
  tracked: IncludeRow[];
  untracked: IncludeRow[];
} {
  const tracked: IncludeRow[] = [];
  const untracked: IncludeRow[] = [];
  for (const row of rows) {
    if (row.file.status === "U" && row.checked === false) {
      untracked.push(row);
    } else {
      tracked.push(row);
    }
  }
  return { tracked, untracked };
}
