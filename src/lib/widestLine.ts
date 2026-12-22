/** CJK, Hangul and fullwidth forms, which take two monospace columns. */
const isWide = (code: number) =>
  code >= 0x1100 &&
  (code <= 0x115f ||
    (code >= 0x2e80 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xff60));

/** Index of the line that takes the most monospace columns, found without
 * laying any of them out (0 when there are no lines). `tabSize` defaults to
 * Tailwind's base `tab-size`. */
export function widestLineIndex(lines: string[], tabSize = 4): number {
  let widest = 0;
  let max = 0;
  lines.forEach((line, index) => {
    let columns = 0;
    for (let i = 0; i < line.length; i++) {
      const code = line.charCodeAt(i);
      columns += code === 9 ? tabSize - (columns % tabSize) : isWide(code) ? 2 : 1;
    }
    if (columns > max) {
      max = columns;
      widest = index;
    }
  });
  return widest;
}
