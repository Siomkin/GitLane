import { describe, expect, it } from "vitest";
import { diffLines, type Chunk } from "./lineDiff";

/** Rebuild `b` from `a` and the chunks: the definition of a correct diff. */
const patch = (a: string[], b: string[], chunks: Chunk[]) => {
  const out: string[] = [];
  let at = 0;
  for (const c of chunks) {
    out.push(...a.slice(at, c.a0), ...b.slice(c.b0, c.b1));
    at = c.a1;
  }
  return [...out, ...a.slice(at)];
};

describe("diffLines", () => {
  it("finds replaced, inserted and deleted runs", () => {
    expect(diffLines(["a", "b", "c"], ["a", "b", "c"])).toEqual([]);
    expect(diffLines([], ["x"])).toEqual([{ a0: 0, a1: 0, b0: 0, b1: 1 }]);
    expect(diffLines(["a", "b", "c", "d"], ["a", "x", "y", "c"])).toEqual([
      { a0: 1, a1: 2, b0: 1, b1: 3 },
      { a0: 3, a1: 4, b0: 4, b1: 4 },
    ]);
  });

  it("ignores a trailing CR", () => {
    expect(diffLines(["a", "b"], ["a\r", "b\r"])).toEqual([]);
  });

  it("rebuilds the new text for many small random inputs", () => {
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 500; round++) {
      const a = Array.from({ length: next(12) }, () => String(next(4)));
      const b = Array.from({ length: next(12) }, () => String(next(4)));
      const chunks = diffLines(a, b);
      expect(patch(a, b, chunks!)).toEqual(b);
      // Neighbouring edits are one chunk.
      chunks!.slice(1).forEach((c, i) => expect(c.a0).toBeGreaterThan(chunks![i].a1));
    }
  });

  it("gives up on texts with nothing in common", () => {
    const lines = (tag: string) => Array.from({ length: 1500 }, (_, i) => `${tag}${i}`);
    expect(diffLines(lines("a"), lines("b"))).toBeNull();
  });
});
