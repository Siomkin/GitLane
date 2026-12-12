// Line-ending style of a text file, so the in-app editor (a <textarea>, which
// always hands back LF) can write a CRLF file back with its CRLF intact.

/** `lf`: no CR at all. `crlf`: every line break is CR LF. `mixed`: anything
 * else (both styles, or a lone CR) — no single style round-trips it. */
export type LineEnding = "lf" | "crlf" | "mixed";

/** The file view's one line cap. The read-only source view renders at most this
 * many lines (one DOM row + tokenizer pass per line would freeze the webview on
 * a file with hundreds of thousands of short lines, well within the backend's
 * 2 MiB byte cap), and the editor drops its highlighted backdrop above it.
 *
 * Above it (larger side) the change-marker diff is skipped too (returns
 * all-`none`): the gutter markers aren't worth a large O(N·D) diff. Using the
 * larger side (not the sum) keeps a normal edit of a file just under the cap
 * from being suppressed. */
export const FILE_VIEW_MAX_LINES = 20_000;

/** Line count of `text` without allocating the lines (1 + newline count). */
export function countLines(text: string): number {
  let n = 1;
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) n++;
  return n;
}

export function lineEndingOf(text: string): LineEnding {
  if (!text.includes("\r")) return "lf";
  const crlf = text.split("\r\n").length - 1;
  const cr = text.split("\r").length - 1;
  const lf = text.split("\n").length - 1;
  return crlf === cr && crlf === lf ? "crlf" : "mixed";
}

/** The text as the editor holds it: CR LF line breaks become LF. */
export const toLf = (text: string): string => text.replace(/\r\n/g, "\n");

/** Write LF text back in the given style (`mixed` files are never edited). */
export const withLineEnding = (text: string, ending: LineEnding): string =>
  ending === "crlf" ? toLf(text).replace(/\n/g, "\r\n") : text;
