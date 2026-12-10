import { describe, expect, it } from "vitest";
import { DiffWhitespace } from "./ui";
import { wordDiff, type CharRange } from "./wordDiff";

const pick = (text: string, ranges: CharRange[]) => ranges.map(([s, e]) => text.slice(s, e));

describe("wordDiff", () => {
  it("marks only the added word when one is appended", () => {
    const result = wordDiff("line 2", "line 2 changed");
    expect(pick("line 2", result!.a)).toEqual([]);
    expect(pick("line 2 changed", result!.b)).toEqual(["changed"]);
  });

  it("marks the replaced operator on both sides", () => {
    const result = wordDiff("return a + b", "return a - b");
    expect(pick("return a + b", result!.a)).toEqual(["+"]);
    expect(pick("return a - b", result!.b)).toEqual(["-"]);
  });

  it("marks each changed word separately around kept punctuation", () => {
    const result = wordDiff("const x = foo(bar)", "const x = baz(qux)");
    expect(pick("const x = baz(qux)", result!.b)).toEqual(["baz", "qux"]);
  });

  it("skips a rewrite that shares no word", () => {
    expect(wordDiff("line 15", "something else")).toBeNull();
  });

  it("skips identical and overly long lines", () => {
    expect(wordDiff("same", "same")).toBeNull();
    const long = Array.from({ length: 500 }, (_, i) => `w${i}`).join(" ");
    expect(wordDiff(long, `${long} x`)).toBeNull();
  });

  it("ignores trailing whitespace under DiffWhitespace.Eol", () => {
    const a = "const x = 1;  ";
    const b = "const x = 2;";
    const result = wordDiff(a, b, DiffWhitespace.Eol);
    expect(pick(a, result!.a)).toEqual(["1"]);
    expect(pick(b, result!.b)).toEqual(["2"]);
    expect(wordDiff("const x = 1;  ", "const x = 1;", DiffWhitespace.Eol)).toBeNull();
  });

  it("ignores whitespace amount changes under DiffWhitespace.Change", () => {
    const a = "  return a + b  ";
    const b = "    return a - b";
    const result = wordDiff(a, b, DiffWhitespace.Change);
    expect(pick(a, result!.a)).toEqual(["+"]);
    expect(pick(b, result!.b)).toEqual(["-"]);

    const amountOnly = wordDiff("  foo(a, b)", "    foo(a,   b)", DiffWhitespace.Change);
    expect(amountOnly).toEqual({ a: [], b: [] });
  });

  it("ignores all whitespace differences under DiffWhitespace.All", () => {
    const a = "  return a+b";
    const b = "    return a - b";
    const result = wordDiff(a, b, DiffWhitespace.All);
    expect(pick(a, result!.a)).toEqual(["+"]);
    expect(pick(b, result!.b)).toEqual(["-"]);

    const spacingOnly = wordDiff("  a+b", "    a + b  ", DiffWhitespace.All);
    expect(spacingOnly).toEqual({ a: [], b: [] });

    // Kept syntax splits marks while contiguous unkept tokens merge without
    // highlighting intervening ignored spaces.
    const c = "return foo(a) + x";
    const d = "  return   baz(a)   -   y  ";
    const compound = wordDiff(c, d, DiffWhitespace.All);
    expect(pick(c, compound!.a)).toEqual(["foo", "+", "x"]);
    expect(pick(d, compound!.b)).toEqual(["baz", "-", "y"]);

    const merged = wordDiff("return foo+1", "  return   bar-2  ", DiffWhitespace.All);
    expect(pick("return foo+1", merged!.a)).toEqual(["foo+1"]);
    expect(pick("  return   bar-2  ", merged!.b)).toEqual(["bar-2"]);

    // Spaces removed/added inside words do not trigger false highlights alongside a real edit.
    const splitWord = wordDiff("foo bar 1", "foobar 2", DiffWhitespace.All);
    expect(pick("foo bar 1", splitWord!.a)).toEqual(["1"]);
    expect(pick("foobar 2", splitWord!.b)).toEqual(["2"]);

    // Prefix/extension word replacements stay symmetric across both sides.
    const prefixReplace = wordDiff("let x = foo;", "let x = foobar;", DiffWhitespace.All);
    expect(pick("let x = foo;", prefixReplace!.a)).toEqual(["foo"]);
    expect(pick("let x = foobar;", prefixReplace!.b)).toEqual(["foobar"]);

    const reverseReplace = wordDiff("let x = foobar;", "let x = foo;", DiffWhitespace.All);
    expect(pick("let x = foobar;", reverseReplace!.a)).toEqual(["foobar"]);
    expect(pick("let x = foo;", reverseReplace!.b)).toEqual(["foo"]);

    expect(wordDiff("foo bar", "foobar", DiffWhitespace.All)).toEqual({ a: [], b: [] });
    expect(wordDiff("line 15", "something else", DiffWhitespace.All)).toBeNull();
  });
});
