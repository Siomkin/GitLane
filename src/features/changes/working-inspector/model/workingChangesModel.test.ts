import { describe, expect, it } from "vitest";
import type { FileChange, WorkingChanges } from "@/lib/api";
import { emptyAdvancedState } from "@/lib/advancedRepoState";
import { FileListSort, FileListView } from "@/lib/ui";
import { includeRows } from "@/features/review/working-rows/includeList";
import { sortChangedFiles, sortForView, splitTrackedUntracked } from "./workingChangesModel";

const file = (path: string, status: FileChange["status"] = "M"): FileChange => ({
  path,
  status,
  add: 1,
  del: 0,
  binary: false,
});

const emptyChanges = (overrides: Partial<WorkingChanges>): WorkingChanges => ({
  staged: [],
  unstaged: [],
  conflicted: [],
  advanced: emptyAdvancedState,
  ...overrides,
});

describe("sortChangedFiles", () => {
  it("returns a fresh array without mutating input", () => {
    const input = [file("src/alpha.ts"), file("docs/zebra.md")];
    const sorted = sortChangedFiles(input, FileListSort.Path);
    expect(sorted).not.toBe(input);
    expect(input.map((f) => f.path)).toEqual(["src/alpha.ts", "docs/zebra.md"]);
  });

  it("sorts by UTF-16 full path in Path mode and inverts by basename in Name mode", () => {
    const input = [file("docs/zebra.md"), file("src/alpha.ts")];
    expect(sortChangedFiles(input, FileListSort.Path).map((f) => f.path)).toEqual([
      "docs/zebra.md",
      "src/alpha.ts",
    ]);
    expect(sortChangedFiles(input, FileListSort.Name).map((f) => f.path)).toEqual([
      "src/alpha.ts",
      "docs/zebra.md",
    ]);
  });

  it("uses case-insensitive basename order in Name mode and UTF-16 full-path order for Path and ties", () => {
    const dupes = [file("src/b/index.ts"), file("src/a/index.ts")];
    expect(sortChangedFiles(dupes, FileListSort.Name).map((f) => f.path)).toEqual([
      "src/a/index.ts",
      "src/b/index.ts",
    ]);

    // Uppercase ASCII precedes lowercase ASCII in UTF-16 code-unit order.
    const mixedCaseTies = [file("src/a/index.ts"), file("src/B/index.ts")];
    expect(sortChangedFiles(mixedCaseTies, FileListSort.Path).map((f) => f.path)).toEqual([
      "src/B/index.ts",
      "src/a/index.ts",
    ]);
    expect(sortChangedFiles(mixedCaseTies, FileListSort.Name).map((f) => f.path)).toEqual([
      "src/B/index.ts",
      "src/a/index.ts",
    ]);

    const caseInsensitiveNames = [file("src/Beta.ts"), file("src/alpha.ts")];
    expect(sortChangedFiles(caseInsensitiveNames, FileListSort.Name).map((f) => f.path)).toEqual([
      "src/alpha.ts",
      "src/Beta.ts",
    ]);
  });

  it("sortForView sorts in List view and preserves input order in Tree view", () => {
    const input = [file("docs/zebra.md"), file("src/alpha.ts")];
    expect(sortForView(input, FileListView.Path, FileListSort.Name).map((f) => f.path)).toEqual([
      "src/alpha.ts",
      "docs/zebra.md",
    ]);
    expect(sortForView(input, FileListView.Tree, FileListSort.Name).map((f) => f.path)).toEqual([
      "docs/zebra.md",
      "src/alpha.ts",
    ]);
  });
});

describe("splitTrackedUntracked", () => {
  it("keeps tracked, staged-added, and partially staged rows in Tracked and pure untracked in Untracked", () => {
    const changes = emptyChanges({
      staged: [file("added.ts", "A"), file("partial.ts", "M")],
      unstaged: [file("partial.ts", "M"), file("modified.ts", "M"), file("new.txt", "U")],
    });
    const rows = includeRows(changes);
    const { tracked, untracked } = splitTrackedUntracked(rows);

    expect(tracked.map((r) => [r.path, r.checked])).toEqual([
      ["added.ts", true],
      ["modified.ts", false],
      ["partial.ts", "mixed"],
    ]);
    expect(untracked.map((r) => [r.path, r.checked])).toEqual([["new.txt", false]]);
  });

  it("keeps a staged deletion with an untracked recreation in Tracked as one mixed row", () => {
    const changes = emptyChanges({
      staged: [file("recreated.ts", "D")],
      unstaged: [file("recreated.ts", "U")],
    });
    const rows = includeRows(changes);
    const { tracked, untracked } = splitTrackedUntracked(rows);

    expect(untracked).toEqual([]);
    expect(tracked).toHaveLength(1);
    expect(tracked[0]).toMatchObject({
      path: "recreated.ts",
      source: "unstaged",
      checked: "mixed",
      file: { status: "U" },
    });
    // Both diffs remain present in WorkingChanges for the partial-stage switcher.
    expect(changes.staged.some((f) => f.path === "recreated.ts")).toBe(true);
    expect(changes.unstaged.some((f) => f.path === "recreated.ts")).toBe(true);
  });
});
