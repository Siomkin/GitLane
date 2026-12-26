import { describe, expect, it } from "vitest";
import {
  buildResolved,
  conflictRegionCount,
  decidedCount,
  effectiveDecision,
  endsWithNewline,
  hasMalformedHunk,
  hunkFingerprint,
  isResolved,
  parseConflict,
  tokenize,
  type ConflictRegion,
  type HunkChoice,
  type Region,
  type WholeDecision,
} from "./conflictModel";

// Choice fixtures. The pure model never reads the fingerprint (only the
// staging derivations validate it), so tests use a stand-in print.
const whole = (decision: WholeDecision): HunkChoice => ({ kind: "whole", decision, print: "p" });
const custom = (...ls: string[]): HunkChoice => ({ kind: "custom", lines: ls, print: "p" });

const TWO_WAY = [
  "function greet() {",
  "<<<<<<< HEAD",
  '  return "ours";',
  "=======",
  '  return "theirs";',
  ">>>>>>> feature",
  "}",
  "",
].join("\n");

const DIFF3 = [
  "<<<<<<< HEAD",
  "a-ours",
  "||||||| base",
  "a-base",
  "=======",
  "a-theirs",
  ">>>>>>> feature",
].join("\n");

describe("parseConflict", () => {
  it("splits context and a 2-way conflict hunk", () => {
    const regions = parseConflict(TWO_WAY);
    expect(regions.map((r) => r.kind)).toEqual(["ctx", "cf", "ctx"]);
    const cf = regions[1] as Extract<Region, { kind: "cf" }>;
    expect(cf.ours).toEqual(['  return "ours";']);
    expect(cf.theirs).toEqual(['  return "theirs";']);
    expect(cf.base).toBeNull();
    expect((regions[0] as Extract<Region, { kind: "ctx" }>).lines).toEqual(["function greet() {"]);
    expect((regions[2] as Extract<Region, { kind: "ctx" }>).lines).toEqual(["}"]);
  });

  it("captures the diff3 base section", () => {
    const regions = parseConflict(DIFF3);
    const cf = regions[0] as Extract<Region, { kind: "cf" }>;
    expect(cf.ours).toEqual(["a-ours"]);
    expect(cf.base).toEqual(["a-base"]);
    expect(cf.theirs).toEqual(["a-theirs"]);
  });

  it("returns a single context region for a marker-free file", () => {
    const regions = parseConflict("line a\nline b\n");
    expect(regions).toHaveLength(1);
    expect(regions[0].kind).toBe("ctx");
  });

  it("does not emit a phantom trailing empty line", () => {
    const regions = parseConflict("a\nb\n");
    expect((regions[0] as Extract<Region, { kind: "ctx" }>).lines).toEqual(["a", "b"]);
  });
});

describe("parseConflict edge cases", () => {
  type Cf = Extract<Region, { kind: "cf" }>;

  it("tolerates a hunk with no closing >>>>>>> marker", () => {
    const regions = parseConflict("<<<<<<< HEAD\nours\n=======\ntheirs");
    const cf = regions.find((r): r is Cf => r.kind === "cf")!;
    expect(cf.ours).toEqual(["ours"]);
    expect(cf.theirs).toEqual(["theirs"]);
  });

  it("parses two consecutive conflict hunks", () => {
    const src = [
      "<<<<<<< HEAD",
      "a-ours",
      "=======",
      "a-theirs",
      ">>>>>>> x",
      "<<<<<<< HEAD",
      "b-ours",
      "=======",
      "b-theirs",
      ">>>>>>> x",
    ].join("\n");
    const regions = parseConflict(src);
    expect(regions.map((r) => r.kind)).toEqual(["cf", "cf"]);
    expect(conflictRegionCount(regions)).toBe(2);
  });

  it("handles an empty ours side", () => {
    const regions = parseConflict("<<<<<<< HEAD\n=======\nonly-theirs\n>>>>>>> x");
    const cf = regions[0] as Cf;
    expect(cf.ours).toEqual([]);
    expect(cf.theirs).toEqual(["only-theirs"]);
  });

  it("treats an indented marker-like line as content, not a structural marker", () => {
    // Markers are only recognised at column 0 (startsWith), so a line that merely
    // contains "=======" stays content and never splits a hunk.
    const regions = parseConflict("before\n  ======= not a real marker\nafter");
    expect(regions).toHaveLength(1);
    expect(regions[0].kind).toBe("ctx");
  });

  it("still detects markers when lines end with CR (CRLF files)", () => {
    const src = "ctx\r\n<<<<<<< HEAD\r\nours\r\n=======\r\ntheirs\r\n>>>>>>> x\r\n";
    expect(conflictRegionCount(parseConflict(src))).toBe(1);
  });
});

describe("counts", () => {
  const regions = parseConflict(TWO_WAY);

  it("counts conflict hunks", () => {
    expect(conflictRegionCount(regions)).toBe(1);
  });

  it("tracks decided hunks and resolution", () => {
    expect(decidedCount(regions, {})).toBe(0);
    expect(isResolved(regions, {})).toBe(false);
    expect(isResolved(regions, { 1: whole("ours") })).toBe(true);
    expect(decidedCount(regions, { 1: whole("ours") })).toBe(1);
  });
});

describe("buildResolved", () => {
  const regions = parseConflict(TWO_WAY);

  it("emits ours", () => {
    expect(buildResolved(regions, { 1: whole("ours") })).toBe(
      'function greet() {\n  return "ours";\n}\n',
    );
  });

  it("emits theirs", () => {
    expect(buildResolved(regions, { 1: whole("theirs") })).toBe(
      'function greet() {\n  return "theirs";\n}\n',
    );
  });

  it("emits both sides in order", () => {
    expect(buildResolved(regions, { 1: whole("both") })).toBe(
      'function greet() {\n  return "ours";\n  return "theirs";\n}\n',
    );
  });

  it("leaves an undecided hunk out", () => {
    expect(buildResolved(regions, {})).toBe("function greet() {\n}\n");
  });

  it("returns an empty string when the resolution contributes no lines", () => {
    // Accepting an empty side for a whole-file conflict is a genuinely empty
    // file — not the lone "\n" that join+append would otherwise produce.
    const rgs = parseConflict("<<<<<<< HEAD\n=======\ntheirs\n>>>>>>> x\n");
    expect(buildResolved(rgs, { 0: whole("ours") })).toBe("");
  });

  it("preserves a file that had no trailing newline", () => {
    // The conflicted source ended without a final newline; resolving it must not
    // silently add one (that would be a content change beyond the resolution).
    const src = "a\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> x\nb";
    expect(endsWithNewline(src)).toBe(false);
    const rgs = parseConflict(src);
    expect(buildResolved(rgs, { 1: whole("ours") }, endsWithNewline(src))).toBe("a\nours\nb");
  });

  it("keeps the trailing newline when the source had one", () => {
    const src = "a\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> x\nb\n";
    expect(endsWithNewline(src)).toBe(true);
    const rgs = parseConflict(src);
    expect(buildResolved(rgs, { 1: whole("ours") }, endsWithNewline(src))).toBe("a\nours\nb\n");
  });
});

describe("malformed markers", () => {
  it("flags a hunk missing its ======= split", () => {
    const rgs = parseConflict("<<<<<<< HEAD\nours\nno-split-or-close");
    expect(hasMalformedHunk(rgs)).toBe(true);
    // Even if every hunk looks "decided", a malformed file must never stage.
    expect(isResolved(rgs, { 0: whole("ours") })).toBe(false);
  });

  it("flags a hunk missing its >>>>>>> close", () => {
    const rgs = parseConflict("<<<<<<< HEAD\nours\n=======\ntheirs");
    expect(hasMalformedHunk(rgs)).toBe(true);
    expect(isResolved(rgs, { 0: whole("theirs") })).toBe(false);
  });

  it("does not flag a well-formed hunk", () => {
    expect(hasMalformedHunk(parseConflict(TWO_WAY))).toBe(false);
  });
});

describe("effectiveDecision", () => {
  it("maps each choice kind — there is no precedence to reconcile", () => {
    expect(effectiveDecision(whole("ours"))).toBe("ours");
    expect(effectiveDecision(custom("merged"))).toBe("custom");
    expect(effectiveDecision(undefined)).toBeUndefined();
  });
});

describe("tokenize", () => {
  it("classifies keywords, strings and identifiers", () => {
    const tokens = tokenize('const x = "hi";');
    expect(tokens.map((t) => t.v).join("")).toBe('const x = "hi";');
    // keyword `const` gets the keyword class, string literal the string class.
    expect(tokens[0].cls).toContain("c678dd");
    expect(tokens.some((t) => t.cls.includes("d99a6a"))).toBe(true);
  });

  it("colours a called name apart from a plain one", () => {
    const [name] = tokenize("total(order)");
    expect(name.cls).toContain("61afef");
    expect(tokenize("total = 1")[0].cls).not.toContain("61afef");
  });

  it("never returns an empty token list", () => {
    expect(tokenize("")).toHaveLength(1);
  });
});

describe("hunkFingerprint (GL-180)", () => {
  const hunk = (ours: string[], theirs: string[], base: string[] | null = null): ConflictRegion => ({
    kind: "cf",
    ours,
    theirs,
    base,
    malformed: false,
  });

  it("is stable for identical sides and changes when either side changes", () => {
    const a = hunkFingerprint(hunk(["x"], ["y"]));
    expect(hunkFingerprint(hunk(["x"], ["y"]))).toBe(a);
    expect(hunkFingerprint(hunk(["x2"], ["y"]))).not.toBe(a);
    expect(hunkFingerprint(hunk(["x"], ["y2"]))).not.toBe(a);
  });

  it("distinguishes lines moving across the ours/theirs boundary", () => {
    expect(hunkFingerprint(hunk(["x", "y"], []))).not.toBe(hunkFingerprint(hunk(["x"], ["y"])));
  });

  it("ignores diff3 base lines (display-only, never part of the resolution)", () => {
    expect(hunkFingerprint(hunk(["x"], ["y"], ["old"]))).toBe(hunkFingerprint(hunk(["x"], ["y"])));
  });
});

describe("custom (rewritten) hunk resolutions", () => {
  const text = ["ctx", "<<<<<<< HEAD", "a", "=======", "b", ">>>>>>> x", "end", ""].join("\n");
  const regions = parseConflict(text);

  it("builds the file from custom lines", () => {
    expect(buildResolved(regions, { 1: custom("merged") })).toBe("ctx\nmerged\nend\n");
    // An empty custom resolution is a decision — it keeps nothing.
    expect(buildResolved(regions, { 1: custom() })).toBe("ctx\nend\n");
    expect(isResolved(regions, { 1: custom() })).toBe(true);
  });

  it("gives typed lines the file's CRLF ending", () => {
    const crlf = parseConflict(text.replace(/\n/g, "\r\n"));
    expect(buildResolved(crlf, { 1: custom("one", "two") })).toBe("ctx\r\none\r\ntwo\r\nend\r\n");
  });
});
