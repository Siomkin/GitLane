/** UTF-8 byte length of a string — what the backend's byte cap measures, so the
 * truncation notice reports bytes, not UTF-16 code units. */
export function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Split `text` into at most `cap` lines and report the true total line count,
 * without materializing every line of a huge (short-lined) file. Only the head
 * that will actually render is allocated as strings; the rest is counted by
 * scanning for newlines. */
export function splitLinesCapped(text: string, cap: number): { lines: string[]; total: number } {
  let total = 1;
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) total++;
  if (total <= cap) return { lines: text.split("\n"), total };

  const lines: string[] = [];
  let start = 0;
  for (let n = 0; n < cap; n++) {
    const nl = text.indexOf("\n", start);
    if (nl === -1) {
      lines.push(text.slice(start));
      break;
    }
    lines.push(text.slice(start, nl));
    start = nl + 1;
  }
  return { lines, total };
}

/** Tab stops in rendered text (Tailwind's base `tab-size`). */
const TAB_SIZE = 4;
/** CJK, Hangul and fullwidth forms, which take two monospace columns. */
const isWide = (code: number) =>
  code >= 0x1100 &&
  (code <= 0x115f ||
    (code >= 0x2e80 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xff60));

/** Index of the line that takes the most monospace columns, found without
 * laying any of them out (0 when there are no lines). */
export function widestLineIndex(lines: string[]): number {
  let widest = 0;
  let max = 0;
  lines.forEach((line, index) => {
    let columns = 0;
    for (let i = 0; i < line.length; i++) {
      const code = line.charCodeAt(i);
      columns += code === 9 ? TAB_SIZE - (columns % TAB_SIZE) : isWide(code) ? 2 : 1;
    }
    if (columns > max) {
      max = columns;
      widest = index;
    }
  });
  return widest;
}
