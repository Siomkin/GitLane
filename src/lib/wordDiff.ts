// Word-level difference between a removed line and the added line that replaces
// it: which character ranges on each side changed. Token-level LCS, where a
// token is a word, a whitespace run, or one punctuation character.

import { DiffWhitespace } from "./ui";

/** Half-open character range `[start, end)` within a line. */
export type CharRange = [number, number];

/** Above this many tokens on either side the O(n·m) table is not worth it. */
const MAX_TOKENS = 400;
const TOKEN = /\w+|\s+|[^\w\s]/g;

const tokenize = (text: string): string[] => text.match(TOKEN) ?? [];
const isSpace = (token: string) => /^\s+$/.test(token);

/** Changed ranges on the old (`a`) and new (`b`) line, or null when the pair is
 * too long to compare or shares no word (a rewrite, not an edit — highlighting
 * all of it would say nothing the line tint does not). */
export function wordDiff(
  a: string,
  b: string,
  whitespace: DiffWhitespace = DiffWhitespace.None,
): { a: CharRange[]; b: CharRange[] } | null {
  if (a === b) return null;
  if (whitespace === DiffWhitespace.All) return wordDiffIgnoreAll(a, b);

  const left = whitespace === DiffWhitespace.None ? a : a.trimEnd();
  const right = whitespace === DiffWhitespace.None ? b : b.trimEnd();
  if (left === right) return null;

  const ta = tokenize(left);
  const tb = tokenize(right);
  if (ta.length > MAX_TOKENS || tb.length > MAX_TOKENS) return null;

  const equal =
    whitespace === DiffWhitespace.Change
      ? (x: string, y: string) => x === y || (isSpace(x) && isSpace(y))
      : (x: string, y: string) => x === y;

  // lcs[i][j] = LCS length of ta[i..] and tb[j..]
  const lcs: number[][] = Array.from({ length: ta.length + 1 }, () => new Array<number>(tb.length + 1).fill(0));
  for (let i = ta.length - 1; i >= 0; i--) {
    for (let j = tb.length - 1; j >= 0; j--) {
      lcs[i][j] = equal(ta[i], tb[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const keepA = new Array<boolean>(ta.length).fill(false);
  const keepB = new Array<boolean>(tb.length).fill(false);
  let sharedWord = false;
  for (let i = 0, j = 0; i < ta.length && j < tb.length; ) {
    if (equal(ta[i], tb[j])) {
      keepA[i] = keepB[j] = true;
      if (!isSpace(ta[i])) sharedWord = true;
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  }
  if (!sharedWord) return null;
  return { a: changedRanges(ta, keepA), b: changedRanges(tb, keepB) };
}

type CharEntry = { ch: string; origIndex: number; tokenIndex: number };
type OrigToken = { isWord: boolean; charCount: number };

function stripWithMap(text: string): { chars: CharEntry[]; tokens: OrigToken[] } {
  const chars: CharEntry[] = [];
  const tokens: OrigToken[] = [];
  let offset = 0;
  for (const token of tokenize(text)) {
    const start = offset;
    offset += token.length;
    if (isSpace(token)) continue;
    const tokenIndex = tokens.length;
    tokens.push({ isWord: /^\w+$/.test(token), charCount: token.length });
    for (let k = 0; k < token.length; k++) {
      chars.push({ ch: token[k], origIndex: start + k, tokenIndex });
    }
  }
  return { chars, tokens };
}

/** Drop any matched character pair whose word token on EITHER side is only
 * partially matched, iterating to a fixed point so both sides stay symmetric
 * (`foo` → `foobar` highlights both `foo` and `foobar`, while `foo bar` →
 * `foobar` keeps every token 100% matched and highlights neither). */
function prunePartialWordPairs(
  sa: { chars: CharEntry[]; tokens: OrigToken[] },
  sb: { chars: CharEntry[]; tokens: OrigToken[] },
  pairs: Array<[number, number]>,
): { keepA: boolean[]; keepB: boolean[]; keptPairs: number } {
  let active = pairs;
  for (;;) {
    const countsA = new Array<number>(sa.tokens.length).fill(0);
    const countsB = new Array<number>(sb.tokens.length).fill(0);
    for (const [i, j] of active) {
      countsA[sa.chars[i].tokenIndex]++;
      countsB[sb.chars[j].tokenIndex]++;
    }
    const next = active.filter(([i, j]) => {
      const tokA = sa.tokens[sa.chars[i].tokenIndex];
      const tokB = sb.tokens[sb.chars[j].tokenIndex];
      if (tokA.isWord && countsA[sa.chars[i].tokenIndex] < tokA.charCount) return false;
      if (tokB.isWord && countsB[sb.chars[j].tokenIndex] < tokB.charCount) return false;
      return true;
    });
    if (next.length === active.length) {
      const keepA = new Array<boolean>(sa.chars.length).fill(false);
      const keepB = new Array<boolean>(sb.chars.length).fill(false);
      for (const [i, j] of next) {
        keepA[i] = true;
        keepB[j] = true;
      }
      return { keepA, keepB, keptPairs: next.length };
    }
    active = next;
  }
}

function wordDiffIgnoreAll(a: string, b: string): { a: CharRange[]; b: CharRange[] } | null {
  const sa = stripWithMap(a);
  const sb = stripWithMap(b);
  if (sa.chars.length > MAX_TOKENS || sb.chars.length > MAX_TOKENS) return null;

  const lcs: number[][] = Array.from(
    { length: sa.chars.length + 1 },
    () => new Array<number>(sb.chars.length + 1).fill(0),
  );
  for (let i = sa.chars.length - 1; i >= 0; i--) {
    for (let j = sb.chars.length - 1; j >= 0; j--) {
      lcs[i][j] =
        sa.chars[i].ch === sb.chars[j].ch
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const pairs: Array<[number, number]> = [];
  for (let i = 0, j = 0; i < sa.chars.length && j < sb.chars.length; ) {
    if (sa.chars[i].ch === sb.chars[j].ch) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  }

  const { keepA, keepB, keptPairs } = prunePartialWordPairs(sa, sb, pairs);
  if (keptPairs === 0) return null;
  return { a: unkeptCharRanges(sa.chars, keepA), b: unkeptCharRanges(sb.chars, keepB) };
}

function unkeptCharRanges(chars: CharEntry[], keep: boolean[]): CharRange[] {
  const ranges: CharRange[] = [];
  let open: CharRange | null = null;
  chars.forEach((entry, i) => {
    if (!keep[i]) {
      if (open && open[1] === entry.origIndex) open[1] = entry.origIndex + 1;
      else {
        if (open) ranges.push(open);
        open = [entry.origIndex, entry.origIndex + 1];
      }
    } else if (open) {
      ranges.push(open);
      open = null;
    }
  });
  if (open) ranges.push(open);
  return ranges;
}

/** Merge runs of unkept tokens into ranges, trimming whitespace at their edges. */
function changedRanges(tokens: string[], keep: boolean[]): CharRange[] {
  const ranges: CharRange[] = [];
  let offset = 0;
  let open: CharRange | null = null;
  tokens.forEach((token, i) => {
    const end = offset + token.length;
    if (!keep[i] && !(open === null && isSpace(token))) {
      if (open) open[1] = end;
      else open = [offset, end];
    } else if (open) {
      ranges.push(open);
      open = null;
    }
    offset = end;
  });
  if (open) ranges.push(open);
  return ranges.map(([start, end]) => {
    const text = tokens.join("").slice(start, end);
    return [start, end - (text.length - text.trimEnd().length)] as CharRange;
  });
}
