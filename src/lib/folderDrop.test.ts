import { describe, expect, it } from "vitest";
import type { DroppedPathProbe } from "@/lib/api";
import { decideFolderDrops, ignoredFileCount } from "./folderDrop";

const probe = (path: string, kind: DroppedPathProbe["kind"], repoRoot: string | null = null): DroppedPathProbe => ({
  path,
  kind,
  repoRoot,
});

describe("decideFolderDrops", () => {
  it("opens a repository at its canonical root (a subdirectory re-roots)", () => {
    const decisions = decideFolderDrops([probe("/w/repo/sub", "repository", "/w/repo")], []);
    expect(decisions).toEqual([{ action: "open", path: "/w/repo" }]);
  });

  it("falls back to the dropped path when no canonical root came back", () => {
    const decisions = decideFolderDrops([probe("/w/repo", "repository", null)], []);
    expect(decisions).toEqual([{ action: "open", path: "/w/repo" }]);
  });

  it("focuses instead of opening when the canonical root is already open", () => {
    const decisions = decideFolderDrops([probe("/w/repo/sub", "repository", "/w/repo")], [
      "/other",
      "/w/repo",
    ]);
    expect(decisions).toEqual([{ action: "focus", path: "/w/repo" }]);
  });

  it("asks to init in place for a plain folder, echoing the dropped path", () => {
    const decisions = decideFolderDrops([probe("/w/not-a-repo", "folder")], ["/w/repo"]);
    expect(decisions).toEqual([{ action: "init-confirm", path: "/w/not-a-repo" }]);
  });

  it("ignores files and vanished paths", () => {
    const decisions = decideFolderDrops(
      [probe("/w/notes.txt", "file"), probe("/w/gone", "missing")],
      [],
    );
    expect(decisions).toEqual([
      { action: "ignore-file", path: "/w/notes.txt" },
      { action: "ignore-missing", path: "/w/gone" },
    ]);
  });

  it("keeps drop order across a mixed drop", () => {
    const decisions = decideFolderDrops(
      [
        probe("/w/notes.txt", "file"),
        probe("/w/b", "folder"),
        probe("/w/repo/sub", "repository", "/w/repo"),
        probe("/w/gone", "missing"),
      ],
      [],
    );
    expect(decisions.map((d) => d.action)).toEqual([
      "ignore-file",
      "init-confirm",
      "open",
      "ignore-missing",
    ]);
  });

  it("counts only the ignored files", () => {
    const decisions = decideFolderDrops(
      [probe("/f", "file"), probe("/g", "missing"), probe("/r", "repository", "/r"), probe("/f2", "file")],
      [],
    );
    expect(ignoredFileCount(decisions)).toBe(2);
  });

  it("deduplicates multiple subdirectories resolving to the same canonical repository root", () => {
    const decisions = decideFolderDrops(
      [
        probe("/w/repo/src", "repository", "/w/repo"),
        probe("/w/repo/docs", "repository", "/w/repo"),
        probe("/w/other", "repository", "/w/other"),
      ],
      [],
    );
    expect(decisions).toEqual([
      { action: "open", path: "/w/repo" },
      { action: "open", path: "/w/other" },
    ]);
  });

  it("deduplicates repeated plain folder paths", () => {
    const decisions = decideFolderDrops(
      [probe("/w/plain", "folder"), probe("/w/plain", "folder")],
      [],
    );
    expect(decisions).toEqual([{ action: "init-confirm", path: "/w/plain" }]);
  });
});
