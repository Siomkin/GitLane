import { describe, expect, it } from "vitest";
import type { ConflictFileContent } from "@/lib/api";
import { autoResolutions } from "./autoRules";

const text = (lines: string[]) => lines.map((line) => `${line}\n`).join("");
const list = (value: string | string[]) => (Array.isArray(value) ? value : [value]);

/** One conflict between unchanged lines; `base` null means added on both sides. */
function file(
  path: string,
  ours: string | string[],
  theirs: string | string[],
  base: string | string[] | null = null,
  above: string[] = ["top"],
  below: string[] = ["end"],
): ConflictFileContent {
  const whole = (side: string | string[]) => text([...above, ...list(side), ...below]);
  return {
    path,
    binary: false,
    tooLarge: false,
    content: whole(["<<<<<<< HEAD", ...list(ours), "=======", ...list(theirs), ">>>>>>> feat"]),
    base: base === null ? null : whole(base),
    ours: whole(ours),
    theirs: whole(theirs),
  };
}

const rules = (...args: Parameters<typeof file>) =>
  autoResolutions(file(...args)).map(({ rule, decision }) => `${rule}:${decision}`);

const SAME = ["same:ours"];

describe("same", () => {
  it("takes Yours when only indentation, trailing space or line endings differ", () => {
    expect(rules("a.ts", ["  if (x) {", "    y();", "  }"], ["if (x) {", "\ty(); ", "}"])).toEqual(SAME);
    expect(rules("a.tsx", "  <b>hi</b>", "    <b>hi</b>")).toEqual(SAME);
    expect(rules("a.ts", "a();\r", "a();")).toEqual(SAME);
  });

  it("ignores spacing next to punctuation where JSX is impossible", () => {
    expect(rules("a.ts", "f( a, [b ,c] ) ;", "f(a,[b, c]);")).toEqual(SAME);
    expect(rules("a.rs", "fn f<'a,'b>(x: &'a str, c: char) { '\"' }", "fn f<'a, 'b>(x: &'a str,c: char) {'\"'}")).toEqual(SAME);
    expect(rules("a.json", '{ "a": [1,2] }', '{"a": [1, 2]}')).toEqual(SAME);
    expect(rules("a.ts", "f(a, b); // it's", "f(a,b); // it's")).toEqual(SAME);
  });

  it.each([
    ["a line break", "a.js", "return value", ["return", "value"]],
    ["a blank line", "a.ts", ["a", "", "b"], ["a", "b"]],
    ["a trailing comma", "a.rs", "(a,)", "(a)"],
    ["string contents", "a.ts", 'f("a, b")', 'f("a,b")'],
    ["template contents", "a.ts", "f(`${x} , y`)", "f(`${x}, y`)"],
    ["a nested template", "a.ts", "`${x ? `a, b` : c}`", "`${x ? `a,b` : c}`"],
    ["comment text", "a.ts", "f(); // a, b", "f(); // a,b"],
    ["a char literal", "a.rs", "f(' ', x)", "f('', x)"],
    ["a regular expression", "a.ts", "/a, b/.test(x)", "/a,b/.test(x)"],
    ["JSX text", "a.tsx", "{first}, {last}", "{first},{last}"],
    ["JSX in a .js file", "a.js", "{first}, {last}", "{first},{last}"],
    ["indentation inside a comment", "a.ts", ["/*", "  a: 1", "*/"], ["/*", "    a: 1", "*/"]],
    ["a space between words", "a.ts", "a  b", "a b"],
    ["a non-breaking space", "a.ts", "\u00a0a", "a"],
  ])("keeps %s meaningful", (_, path, ours, theirs) => {
    expect(rules(path, ours, theirs)).toEqual([]);
  });

  it.each(["a.py", "a.yaml", "a.md", "Makefile", "rs", "a.ts.txt"])("leaves %s alone", (path) => {
    expect(rules(path, "a", "  a")).toEqual([]);
  });
});

describe("files that may hold a literal across lines", () => {
  it.each([
    ["a template around the conflict", "a.ts", ["x = `"], ["`;"]],
    ["a template that opens inside another", "a.ts", ["x = `${y ? `"], ["` : z}`;"]],
    ["a template that opens inside ${}", "a.ts", ["x = `${f("], [")}`;"]],
    ["a continued string", "a.ts", ["x = 'a \\"], ["b';"]],
    ["a multi-line Rust string", "a.rs", ['let x = "'], ['";']],
    ["a Rust raw string", "a.rs", ['let x = r#"a"#;'], []],
    ["a Rust raw byte string", "a.rs", ['let x = br"a";'], []],
    ["a comment that never closes", "a.ts", ["/* a"], []],
    ["a template behind a URL in JSX text", "a.tsx", ["<p>http://x {`"], ["`}</p>"]],
    ["a possible regular expression with a quote", "a.ts", ["if (x) /'/.test(y)"], []],
  ])("refuses %s", (_, path, above, below) => {
    expect(rules(path, "a", "  a", null, above, below)).toEqual([]);
  });

  it.each([
    ["a closed template", "a.ts", ["x = `a ${b ? `c` : `d`} e`;"]],
    ["a block comment with a quote", "a.ts", ["/* it's", " * ` */"]],
    ["nested Rust comments", "a.rs", ["/* a /* b */ it's */"]],
    ["a Rust raw identifier", "a.rs", ["let r#type = b'\\'';"]],
    ["a regular expression with quotes", "a.ts", ["x.replace(/[\"'`/]/g, '');"]],
    ["division", "a.ts", ["a = b / c; // it's a / b"]],
    ["JSX tags", "a.tsx", ['<a><b c="d" /></a><b c="d" />']],
  ])("reads %s", (_, path, above) => {
    expect(rules(path, "a", "  a", null, above)).toEqual(SAME);
  });

  it("refuses when only the ancestor is unclear", () => {
    const content = file("a.ts", "a", "  a", "b");
    expect(autoResolutions({ ...content, base: "x = `\n`\n" })).toEqual([]);
  });

  it("reads a conflict that holds half a block comment", () => {
    const half = (pad: string) => [" * @param b", " */", `${pad}g(a, b) {`];
    expect(rules("a.ts", half(""), half("  "), null, ["/**", " * Doc."], ["}"])).toEqual(SAME);
  });

  it("does not match a comment line with a code line", () => {
    const content = file("a.ts", "a", "  a");
    const twice = "<<<<<<< HEAD\n/*\n=======\nx\n>>>>>>> feat\n<<<<<<< HEAD\na\n=======\n  a\n>>>>>>> feat\n/* */\n";
    expect(autoResolutions({ ...content, content: twice, ours: null, theirs: null })).toEqual([]);
  });
});

describe("reformat", () => {
  it("takes the side that changed more than layout", () => {
    expect(rules("a.ts", "f(a, b)", "f(a,c)", "f(a,b)")).toEqual(["reformat:theirs"]);
    expect(rules("a.ts", "f(a,c)", "f(a, b)", "f(a,b)")).toEqual(["reformat:ours"]);
    expect(rules("a.js", ["  a()", "  b()"], ["a()", "c()"], ["a()", "b()"])).toEqual(["reformat:theirs"]);
  });

  it("takes a deletion over a reformat", () => {
    expect(rules("a.ts", "  a()", [], "a()")).toEqual(["reformat:theirs"]);
  });

  it("never combines edits, and needs an ancestor", () => {
    expect(rules("a.ts", "slice(1, n)", "slice(0, n - 1)", "slice(0, n)")).toEqual([]);
    expect(rules("a.ts", "f(a, b)", "f(a,c)")).toEqual([]);
    expect(rules("a.ts", [], "a()", [])).toEqual([]);
  });

  it("needs ancestor lines both sides agree on", () => {
    const content = "<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> feat\nx\n";
    const unsure = { path: "a.ts", content, binary: false, tooLarge: false, base: "x\nx\nx\n", ours: null, theirs: null };
    expect(autoResolutions(unsure)).toEqual([]);
  });

  it("needs the index stages, not just diff3 markers", () => {
    const content = "<<<<<<< HEAD\nf(a, b)\n||||||| base\nf(a,b)\n=======\nf(a,c)\n>>>>>>> feat\n";
    const bare = { path: "a.ts", content, binary: false, tooLarge: false, base: null, ours: null, theirs: null };
    expect(autoResolutions(bare)).toEqual([]);
    const staged = { ...bare, base: "f(a,b)\n", ours: "f(a, b)\n", theirs: "f(a,c)\n" };
    expect(autoResolutions(staged)).toEqual([{ regionIdx: 0, rule: "reformat", decision: "theirs" }]);
  });

  /** The markers git writes, with shared lines moved out of the conflict. */
  const trimmed = (content: string[], base: string[], ours: string[], theirs: string[]) =>
    autoResolutions({
      path: "a.ts", binary: false, tooLarge: false,
      content: text(content), base: text(base), ours: text(ours), theirs: text(theirs),
    }).map(({ rule, decision }) => `${rule}:${decision}`);

  it("keeps a line one side added when git trimmed the conflict", () => {
    expect(
      trimmed(
        ["}", "<<<<<<< HEAD", "  y();", "=======", "  }", "y();", ">>>>>>> feat"],
        ["  }", "y();"],
        ["}", "  y();"],
        ["}", "  }", "y();"],
      ),
    ).toEqual(["reformat:theirs"]);
  });

  it("offers nothing when git merged one side's change into the same lines", () => {
    expect(
      trimmed(
        ["x();", "z();", "z();", "<<<<<<< HEAD", "new();", "=======", ">>>>>>> feat"],
        ["  x();", "z();", "  z();"],
        ["  x();", "z();", "new();"],
        ["x();", "z();", "z();"],
      ),
    ).toEqual([]);
  });

  it("does not pair a re-indented line with its twin", () => {
    expect(
      trimmed(
        ["a();", "    x();", "<<<<<<< HEAD", "=======", "    z();", ">>>>>>> feat", "  z();"],
        ["  x();", "  z();", "z();"],
        ["a();", "    x();", "  z();"],
        ["    x();", "    z();", "  z();"],
      ),
    ).toEqual(["reformat:ours"]);
  });

  it("sees a reformat when git trimmed the lines both sides reformatted", () => {
    expect(
      trimmed(
        ["  start();", "  if (a) {", "<<<<<<< HEAD", "    one();", "=======", "    if (b) {", "      one();", "    }", ">>>>>>> feat", "  }"],
        ["start();", "if (a) {", "  one();", "}"],
        ["  start();", "  if (a) {", "    one();", "  }"],
        ["  start();", "  if (a) {", "    if (b) {", "      one();", "    }", "  }"],
      ),
    ).toEqual(["reformat:theirs"]);
  });

  it("offers nothing when a criss-cross merge nests markers", () => {
    const content = [
      "<<<<<<< HEAD", "  f(1)", "||||||| base", "<<<<<<<<< one", "f(2)", "=========", "f(1)", ">>>>>>>>> two",
      "=======", "f(3)", ">>>>>>> feat",
    ];
    expect(trimmed(content, ["f(2)"], ["  f(1)"], ["f(3)"])).toEqual([]);
  });

  it("offers nothing when the markers are malformed", () => {
    const content = file("a.ts", "a", "  a");
    expect(autoResolutions({ ...content, content: content.content.replace(/>{7}.*\n/, "") })).toEqual([]);
  });
});
