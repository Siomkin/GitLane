// Reduces each line of a file to what is left once its layout is removed, so two
// lines are "the same code, laid out differently" exactly when their keys match.
//
// Whitespace inside a string is content, and a conflict can start inside a string
// opened far above it. So a whole file is read from the top, and refused (null)
// when any line might start or end inside one. Refusing a harmless file costs a
// convenience; misreading one costs a wrong merge.

interface Language {
  rust: boolean;
  /** JSX text gives inner spaces a meaning, so only indentation is layout. */
  jsx: boolean;
}

const script = { rust: false, jsx: false };
const jsx = { rust: false, jsx: true };
const LANGUAGES: Record<string, Language> = {
  ts: script, mts: script, cts: script, json: script, jsonc: script,
  tsx: jsx, jsx, js: jsx, mjs: jsx, cjs: jsx,
  rs: { rust: true, jsx: false },
};

export const languageOf = (path: string): Language | undefined =>
  LANGUAGES[/\.([^./\\]+)$/.exec(path)?.[1].toLowerCase() ?? ""];

const PUNCTUATION = new Set(",;()[]{}");
const SPACES = /[ \t]+/y;
const REGEX = /\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])+\//y;
const RAW_STRING = /[bc]?r#*"/y;
const RUST_CHAR = /'(?:\\(?:x[\da-fA-F]{2}|u\{[^}]*\}|.)|[^\\'])'/uy;
const BEFORE_REGEX = new Set("(,=:[!&|?{;+-*%~^");
const KEYWORD_BEFORE_REGEX = /(?:^|[^\w$.])(?:return|typeof|case|in|of|void|delete|throw|new|do|else|yield|await|instanceof)$/;

const matchAt = (pattern: RegExp, line: string, at: number): string | null => {
  pattern.lastIndex = at;
  return pattern.exec(line)?.[0] ?? null;
};

/** The regular expression opening at `at`, "" for a plain slash, or null when it
 * can't be told and guessing wrong would hide a quote or a comment. */
function regexAt(line: string, at: number): string | null {
  const before = line.slice(0, at).trimEnd();
  const prev = before.slice(-1);
  if (BEFORE_REGEX.has(prev) || KEYWORD_BEFORE_REGEX.test(before)) {
    const regex = matchAt(REGEX, line, at);
    if (regex) return regex;
  }
  // `</div>`, `<br />`, and a division after a value.
  if (prev === "<" || line[at + 1] === ">" || /[\w$\]"'`]/.test(prev)) return "";
  const rest = line.slice(at + 1);
  return rest.includes("/") && /["'`]|\/[/*]/.test(rest) ? null : "";
}

/** One key per line, or null when the file may hold a literal that spans lines. */
export function layoutKeys(lines: string[], { rust, jsx }: Language): string[] | null {
  const keys: string[] = [];
  let comment = 0; // open block comments; only Rust nests them
  for (const line of lines) {
    // JSX text can hold a `//` or `/*` that is no comment and would hide a template.
    if (jsx && line.split("`").length % 2 === 0) return null;
    const startsInComment = comment > 0;
    // Open templates ("`") and the braces inside their `${}`.
    const open: string[] = [];
    let key = "";
    let slash = false;
    let afterPunctuation = false;
    let at = 0;
    while (at < line.length) {
      const char = line[at];
      const pair = line.slice(at, at + 2);
      let text = char;
      let punctuation = false;
      if (comment > 0) {
        if (pair === "*/") comment--;
        else if (rust && pair === "/*") comment++;
        if (pair === "*/" || (rust && pair === "/*")) text = pair;
      } else if (open[open.length - 1] === "`") {
        if (char === "\\") text = pair;
        else if (char === "`") open.pop();
        else if (pair === "${") {
          text = pair;
          open.push("{");
        }
      } else if (pair === "//") {
        text = line.slice(at);
      } else if (pair === "/*") {
        text = pair;
        comment++;
      } else if (char === "/") {
        const regex = rust ? "" : regexAt(line, at);
        if (regex === null) return null;
        text = regex || char;
        slash = true;
      } else if (char === '"' || (char === "'" && !rust)) {
        let end = at + 1;
        while (end < line.length && line[end] !== char) end += line[end] === "\\" ? 2 : 1;
        if (end >= line.length) return null;
        text = line.slice(at, end + 1);
      } else if (char === "'") {
        // Without a closing quote it is a lifetime.
        text = matchAt(RUST_CHAR, line, at) ?? char;
      } else if (rust && /[bcr]/.test(char) && !/\w/.test(line[at - 1] ?? "") && matchAt(RAW_STRING, line, at)) {
        return null;
      } else if (char === "`" && !rust) {
        open.push(char);
      } else if (char === " " || char === "\t") {
        text = matchAt(SPACES, line, at)!;
        at += text.length;
        if (!afterPunctuation && !PUNCTUATION.has(line[at])) key += text;
        continue;
      } else if (PUNCTUATION.has(char)) {
        punctuation = true;
        if (open.length > 0 && char === "{") open.push(char);
        else if (open.length > 0 && char === "}") open.pop();
      }
      key += text;
      afterPunctuation = punctuation;
      at += text.length;
    }
    if (open.length > 0) return null;
    // A slash may still open a regular expression, where a space is content.
    const exact = jsx || slash;
    const text = (exact ? line : key).replace(/[ \t\r]+$/, "");
    // Indentation inside a comment can carry meaning, such as nesting in an example.
    keys.push(startsInComment ? `*${text}` : ` ${text.replace(/^[ \t]+/, "")}`);
  }
  return comment > 0 ? null : keys;
}
