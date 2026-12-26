// Minimal syntax tokenisation for the conflict panes. Deliberately not the
// full diff highlighter: these panes render short, already-split lines.

import type { Token } from "./types";
const KEYWORDS = new Set([
  "import", "from", "const", "let", "var", "function", "export", "type", "as", "return",
  "if", "else", "void", "new", "true", "false", "await", "async", "interface", "extends",
  "null", "class", "for", "while", "switch", "case", "break", "continue", "default", "this",
]);

// The colours of `@/lib/highlight`, so code looks the same as in the 3-way view.
const TOKEN_CLASS: Record<string, string> = {
  plain: "text-[#222732] dark:text-[#b8bfcc]",
  kw: "text-[#a626a4] dark:text-[#c678dd]",
  str: "text-[#b56305] dark:text-[#d99a6a]",
  com: "text-[#6e7781] dark:text-[#7f848e] italic",
  num: "text-[#8a6d1f] dark:text-[#d19a66]",
  type: "text-[#9a6700] dark:text-[#e5c07b]",
  fn: "text-[#3a6fd8] dark:text-[#61afef]",
  punct: "text-[#5a626d] dark:text-[#7f8696]",
};

const TOKEN_RE =
  /(\s+)|(\/\/[^\n]*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\d+(?:\.\d+)?)|([A-Za-z_$][A-Za-z0-9_$]*)|([^\sA-Za-z0-9_$])/g;

/** Lightweight, language-agnostic syntax tokenization for a single code line —
 * good enough to give conflict hunks the same readable colouring as the diff
 * viewer without pulling in a full highlighter. */
export function tokenize(line: string): Token[] {
  const out: Token[] = [];
  let match: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;
  while ((match = TOKEN_RE.exec(line))) {
    let cls = "plain";
    let value: string;
    if (match[1]) {
      cls = "plain";
      value = match[1];
    } else if (match[2]) {
      cls = "com";
      value = match[2];
    } else if (match[3]) {
      cls = "str";
      value = match[3];
    } else if (match[4]) {
      cls = "num";
      value = match[4];
    } else if (match[5]) {
      value = match[5];
      cls = KEYWORDS.has(value) ? "kw" : /^[A-Z]/.test(value) ? "type" : line[TOKEN_RE.lastIndex] === "(" ? "fn" : "plain";
    } else {
      cls = "punct";
      value = match[6];
    }
    out.push({ v: value, cls: TOKEN_CLASS[cls] });
  }
  if (out.length === 0) out.push({ v: " ", cls: "" });
  return out;
}
