// Line-level Myers O(N·D) diff: which runs of `a` were replaced by which runs
// of `b`. Lines compare without their trailing CR, so an LF blob lines up with
// its CRLF checkout.

/** `a[a0, a1)` was replaced by `b[b0, b1)`. */
export interface Chunk {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
}

// shortcut: gives up past this many edits (the trace is D² ints, 16 MB here);
// swap in a linear-space diff if real conflicts ever hit it.
const MAX_EDITS = 2000;

export const stripCr = (line: string) => (line.endsWith("\r") ? line.slice(0, -1) : line);

/** Lines from a textarea, which drops every CR, with their endings back: a line
 * still in `from` keeps the one it had there, the rest follow the file. */
export function restoreEndings(lines: string[], from: string[], crlf: boolean): string[] {
  const out = lines.map((line) => stripCr(line) + (crlf ? "\r" : ""));
  const chunks = diffLines(from, lines);
  if (!chunks) return out;
  let i = 0;
  let j = 0;
  for (const chunk of [...chunks, { a1: from.length, b0: lines.length, b1: lines.length }]) {
    while (j < chunk.b0) out[j++] = from[i++];
    i = chunk.a1;
    j = chunk.b1;
  }
  return out;
}

/** Give equal lines (CR aside) the same number, so the diff compares integers. */
function intern(a: string[], b: string[]): [Int32Array, Int32Array] {
  const ids = new Map<string, number>();
  const encode = (lines: string[]) =>
    Int32Array.from(lines, (raw) => {
      const line = stripCr(raw);
      let id = ids.get(line);
      if (id === undefined) ids.set(line, (id = ids.size));
      return id;
    });
  return [encode(a), encode(b)];
}

/** The furthest-reaching points of every edit distance up to the solution, or
 * null past {@link MAX_EDITS}. `trace[d][k + d]` is the x reached on diagonal k. */
function shortestEdit(x: Int32Array, y: Int32Array): Int32Array[] | null {
  const n = x.length;
  const m = y.length;
  const limit = Math.min(n + m, MAX_EDITS);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= limit; d++) {
    const prev = trace[d - 1];
    const row = new Int32Array(2 * d + 1);
    trace.push(row);
    for (let k = -d; k <= d; k += 2) {
      let i = prev ? stepInto(prev, d, k).i : 0;
      let j = i - k;
      while (i < n && j < m && x[i] === y[j]) {
        i++;
        j++;
      }
      row[k + d] = i;
      if (i >= n && j >= m) return trace;
    }
  }
  return null;
}

/** Where diagonal `k` starts at distance `d`: one insertion or deletion from
 * the better neighbour at `d - 1`. */
function stepInto(prev: Int32Array, d: number, k: number): { i: number; from: number } {
  const at = (diagonal: number) => prev[diagonal + d - 1];
  const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
  return down ? { i: at(k + 1), from: k + 1 } : { i: at(k - 1) + 1, from: k - 1 };
}

/** The replaced runs in order, or null when the two are too different to be
 * worth comparing. */
export function diffLines(a: string[], b: string[]): Chunk[] | null {
  const [x, y] = intern(a, b);
  let head = 0;
  while (head < x.length && head < y.length && x[head] === y[head]) head++;
  let tail = 0;
  while (
    tail < x.length - head &&
    tail < y.length - head &&
    x[x.length - 1 - tail] === y[y.length - 1 - tail]
  )
    tail++;
  const midX = x.subarray(head, x.length - tail);
  const midY = y.subarray(head, y.length - tail);
  if (midX.length === 0 && midY.length === 0) return [];
  if (midX.length === 0 || midY.length === 0)
    return [{ a0: head, a1: head + midX.length, b0: head, b1: head + midY.length }];

  const trace = shortestEdit(midX, midY);
  if (!trace) return null;

  // Walk back from the end; single edits with no match between them join up.
  const chunks: Chunk[] = [];
  let i = midX.length;
  let j = midY.length;
  for (let d = trace.length - 1; d > 0; d--) {
    const k = i - j;
    const start = stepInto(trace[d - 1], d, k);
    const fromI = trace[d - 1][start.from + d - 1];
    const fromJ = fromI - start.from;
    const endI = start.i;
    const endJ = start.i - k;
    const next = chunks[chunks.length - 1];
    if (next && next.a0 === head + endI && next.b0 === head + endJ) {
      next.a0 = head + fromI;
      next.b0 = head + fromJ;
    } else {
      chunks.push({ a0: head + fromI, a1: head + endI, b0: head + fromJ, b1: head + endJ });
    }
    i = fromI;
    j = fromJ;
  }
  return chunks.reverse();
}
