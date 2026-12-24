// Pure sorting and Tracked/Untracked partitioning for the Working Changes
// inspector. Kept React- and store-free so ordering and partial-stage rules
// have a direct unit-test boundary.

import { basename } from "@/lib/paths";
import { FileListSort, FileListView } from "@/lib/ui";
import type { IncludeRow } from "@/features/review/working-rows/includeList";

/** Reused collator so Name sorting avoids per-comparison Intl option setup. */
const NAME_COLLATOR = new Intl.Collator(undefined, { sensitivity: "base" });

/** Deterministic UTF-16 code-unit path order, matching `deriveReviewRows`. */
export function comparePathUtf16(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Return a fresh copy sorted by full repo-relative path (`Path`) or by
 * case-insensitive file basename with UTF-16 full-path tie-breaking (`Name`).
 * Name mode precomputes basenames once (Schwartzian transform) and reuses a
 * module-level `Intl.Collator` so large working trees stay responsive. */
export function sortChangedFiles<T extends { path: string }>(
  files: readonly T[],
  sort: FileListSort,
): T[] {
  if (sort === FileListSort.Name) {
    const keyed = files.map((item) => ({ item, name: basename(item.path) }));
    keyed.sort((a, b) => {
      const byName = NAME_COLLATOR.compare(a.name, b.name);
      return byName !== 0 ? byName : comparePathUtf16(a.item.path, b.item.path);
    });
    return keyed.map((entry) => entry.item);
  }
  const copy = [...files];
  copy.sort((a, b) => comparePathUtf16(a.path, b.path));
  return copy;
}

/** Apply `sortChangedFiles` only in flat `List` (`FileListView.Path`) view. */
export function sortForView<T extends { path: string }>(
  files: readonly T[],
  view: FileListView,
  sort: FileListSort,
): T[] {
  return view === FileListView.Path ? sortChangedFiles(files, sort) : [...files];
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
