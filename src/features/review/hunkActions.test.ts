import { describe, expect, it } from "vitest";
import type { FileDiff } from "@/lib/api";
import { DiffWhitespace } from "@/lib/ui";
import {
  hunkBody,
  hunkPatchUnavailableReason,
  hunkStaging,
  lineStagePatchUnavailableReason,
} from "./hunkActions";

const diff = (overrides: Partial<FileDiff> = {}): FileDiff => ({
  path: "src/app.ts",
  status: "M",
  add: 1,
  del: 1,
  binary: false,
  truncated: false,
  hunks: [{ header: "@@ -1,1 +1,1 @@", lines: [] }],
  ...overrides,
});

describe("hunkPatchUnavailableReason", () => {
  it("allows ordinary text hunks in working diffs", () => {
    expect(hunkPatchUnavailableReason(diff())).toBeNull();
  });

  it("blocks unsupported hunk patch sources", () => {
    expect(hunkPatchUnavailableReason(diff({ binary: true }))).toContain("Binary");
    expect(hunkPatchUnavailableReason(diff({ truncated: true }))).toContain("full diff");
    expect(hunkPatchUnavailableReason(diff({ status: "U" }))).toContain("Untracked");
    expect(hunkPatchUnavailableReason(diff({ status: "R" }))).toContain("Renamed");
    expect(hunkPatchUnavailableReason(diff({ status: "C" }))).toContain("Copied");
    expect(lineStagePatchUnavailableReason(diff({ status: "C" }))).toContain("Copied");
  });

  it("blocks hunk and line staging whenever ignore-whitespace is active", () => {
    for (const mode of [DiffWhitespace.Eol, DiffWhitespace.Change, DiffWhitespace.All]) {
      expect(hunkPatchUnavailableReason(diff(), mode)).toMatch(/ignore whitespace/i);
      expect(lineStagePatchUnavailableReason(diff(), mode)).toMatch(/ignore whitespace/i);
      const state = hunkStaging(
        diff(),
        { source: "unstaged", onApply: () => {}, onApplyLine: () => {} },
        mode,
      );
      expect(state.unavailableReason).toMatch(/ignore whitespace/i);
      expect(state.lineUnavailable).toMatch(/ignore whitespace/i);
    }
    expect(hunkPatchUnavailableReason(diff(), DiffWhitespace.None)).toBeNull();
  });
});

describe("lineStagePatchUnavailableReason", () => {
  it("allows lines in ordinary modified diffs", () => {
    expect(lineStagePatchUnavailableReason(diff())).toBeNull();
  });

  it("blocks whole-file add/delete diffs (they stage as a whole)", () => {
    expect(lineStagePatchUnavailableReason(diff({ status: "A" }))).toContain("Added/deleted");
    expect(lineStagePatchUnavailableReason(diff({ status: "D" }))).toContain("Added/deleted");
  });

  it("inherits every hunk-staging restriction", () => {
    expect(lineStagePatchUnavailableReason(diff({ binary: true }))).toContain("Binary");
  });
});

describe("hunkBody", () => {
  it("renders one signed line per row, joined by newlines", () => {
    const body = hunkBody({
      header: "@@ -1,2 +1,2 @@",
      lines: [
        { kind: "ctx", oldNo: 1, newNo: 1, content: "a" },
        { kind: "del", oldNo: 2, newNo: null, content: "old" },
        { kind: "add", oldNo: null, newNo: 2, content: "new" },
      ],
    });
    expect(body).toBe(" a\n-old\n+new");
  });
});
