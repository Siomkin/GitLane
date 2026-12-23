import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ConflictFileContent } from "@/lib/api";
import { buildResolved } from "@/features/conflicts/conflictModel";
import { editedRegions, editsFor, pendingBlocks, typedLines } from "./blockEdits";
import { mergeFileOf } from "./mergeBlocks";

const text = (...lines: string[]) => lines.join("\n") + "\n";

/** What `git merge-file` writes for these three versions. */
function merged(base: string, ours: string, theirs: string, ...flags: string[]): ConflictFileContent {
  const dir = mkdtempSync(join(tmpdir(), "gitlane-merge-"));
  try {
    const paths = Object.entries({ ours, base, theirs }).map(([name, body]) => {
      writeFileSync(join(dir, name), body);
      return join(dir, name);
    });
    let content: string;
    try {
      content = execFileSync("git", ["merge-file", "-p", ...flags, ...paths], { encoding: "utf8", stdio: "pipe" });
    } catch (e) {
      // A conflicted merge exits with the number of conflicts.
      content = (e as { stdout: string }).stdout;
    }
    return { path: "f.ts", content, binary: false, tooLarge: false, base, ours, theirs };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const BASE = text("import a", "", "type Hour", "", "peak(hs)", "}", "", "freeze", "", "// span", "span", "}", "", "summary");
const OURS = text("import a", "", "import math", "min = -60", "type Hour", "", "peak(hs) | undefined", "}", "", "freeze", "", "// span", "span fixed", "}", "", "summary");
const THEIRS = text("import a", "", "type Hour", "", "peak(hs) | null", "}", "", "freeze", "heatwave", "", "// span", "span round", "}", "", "summary");

const kinds = (content: ConflictFileContent) => mergeFileOf(content).blocks.map((b) => b.kind);

describe("mergeFileOf", () => {
  it("tells one-side changes from conflicts and context", () => {
    const { blocks } = mergeFileOf(merged(BASE, OURS, THEIRS));
    expect(blocks.map((b) => b.kind)).toEqual([
      "context", "left", "context", "conflict", "context", "right", "context", "conflict", "context",
    ]);
    expect(blocks[1]).toMatchObject({ merged: ["import math", "min = -60"], base: [], theirs: [] });
    expect(blocks[5]).toMatchObject({ merged: ["heatwave"], base: [], ours: [] });
  });

  it("finds each conflict's ancestor lines in stage 1", () => {
    const conflicts = mergeFileOf(merged(BASE, OURS, THEIRS)).blocks.filter((b) => b.kind === "conflict");
    expect(conflicts.map((b) => [b.base, b.baseStart])).toEqual([
      [["peak(hs)"], 5],
      [["span"], 11],
    ]);
  });

  it("still separates one-side changes when git trims a conflict down", () => {
    // Both sides rewrote the block but agree on its first and last line, so
    // git's hunk is smaller than a plain diff3's.
    const content = merged(
      text("h", "", "a", "b", "c", "", "t"),
      text("H", "", "x", "one", "z", "", "t"),
      text("h", "", "x", "two", "z", "", "T"),
    );
    expect(kinds(content)).toEqual(["left", "context", "conflict", "context", "right"]);
  });

  it("handles a one-side deletion", () => {
    const content = merged(text("a", "b", "c", "d", "e"), text("a", "c", "d", "E1"), text("a", "b", "c", "d", "E2"));
    const [, left] = mergeFileOf(content).blocks;
    expect(left).toMatchObject({ kind: "left", merged: [], base: ["b"], ours: [], theirs: ["b"] });
  });

  it("lines an LF blob up with a CRLF checkout", () => {
    const content = merged(BASE, OURS, THEIRS);
    const crlf = { ...content, content: content.content.replace(/\n/g, "\r\n") };
    expect(kinds(crlf)).toEqual(kinds(content));
  });

  it("leaves an edit made outside the merge as context", () => {
    const content = merged(BASE, OURS, THEIRS);
    const edited = { ...content, content: content.content.replace("freeze", "freeze edited") };
    const { blocks } = mergeFileOf(edited);
    const block = blocks.find((b) => b.merged.includes("freeze edited"));
    expect(block).toMatchObject({ kind: "context", merged: expect.arrayContaining(["freeze edited"]) });
    expect(block?.ours).toContain("freeze");
    expect(blocks.filter((b) => b.kind === "left")).toHaveLength(1);
  });

  it("shows add/add without an ancestor or pending changes", () => {
    const content = { ...merged("", text("same", "ours"), text("same", "theirs")), base: null };
    const { blocks } = mergeFileOf(content);
    expect(blocks.map((b) => b.kind)).toEqual(["context", "conflict"]);
    expect(blocks[1].base).toBeNull();
  });

  it("falls back to the markers without stages, and reads a diff3 ancestor", () => {
    const content = { ...merged(BASE, OURS, THEIRS, "--diff3"), base: null, ours: null, theirs: null };
    const { blocks } = mergeFileOf(content);
    expect(new Set(blocks.map((b) => b.kind))).toEqual(new Set(["context", "conflict"]));
    expect(blocks.find((b) => b.kind === "conflict")?.base).toEqual(["peak(hs)"]);
  });
});

describe("block edits", () => {
  const content = merged(BASE, OURS, THEIRS);
  const pick = { 1: { kind: "whole", decision: "ours", print: "" }, 3: { kind: "whole", decision: "ours", print: "" } } as const;
  const build = (c: ConflictFileContent, edits: Parameters<typeof editedRegions>[1]) =>
    buildResolved(editedRegions(c, edits), pick);

  it("ignoring every incoming change rebuilds Yours exactly", () => {
    const { blocks } = mergeFileOf(content);
    expect(pendingBlocks(blocks, {})).toEqual([1, 5]);
    expect(build(content, { 1: { kind: "apply" }, 5: { kind: "ignore" } })).toBe(OURS);
  });

  it("keeps a typed context line, in the file's own line ending", () => {
    const crlf = { ...content, content: content.content.replace(/\n/g, "\r\n") };
    const out = build(crlf, { 0: { kind: "custom", lines: ["import a, b", ""] }, 5: { kind: "ignore" } });
    expect(out.startsWith("import a, b\r\n\r\nimport math\r\n")).toBe(true);
    expect(out.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("drops edits made against another text", () => {
    const edits = { from: "older", blocks: { 0: { kind: "apply" as const } } };
    expect(editsFor(edits, content)).toEqual({});
  });

  it("leaves the endings of untouched lines alone", () => {
    const at = (body: string, lines: string[]) =>
      build({ ...content, content: body, ours: null, theirs: null }, { 0: { kind: "custom", lines } });
    expect(at("a\r\nb\nc\r\nd\r\n", ["a!", "b", "c", "d"])).toBe("a!\r\nb\nc\r\nd\r\n");
    // No newline at the end of the file: the old last line gets a full ending.
    const cut = { ...content, content: "a\r\nb\r\nc", ours: null, theirs: null };
    const typed = editedRegions(cut, { 0: { kind: "custom", lines: ["a", "b", "c", "d"] } });
    expect(buildResolved(typed, {}, false)).toBe("a\r\nb\r\nc\r\nd");
  });

  it("tells one blank line from none", () => {
    expect(typedLines("", ["x"])).toEqual([""]);
    expect(typedLines("", ["whole line"])).toEqual([]);
    expect(typedLines("\n", [])).toEqual([""]);
    expect(typedLines("a\n", ["a"])).toEqual(["a", ""]);
  });
});
