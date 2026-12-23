// The text of one code line: syntax colours plus changed-word marks.

import { useMemo } from "react";
import { useResolvedTheme } from "@/hooks/useResolvedTheme";
import { highlight, Language } from "@/lib/highlight";
import type { CharRange } from "@/lib/wordDiff";

export function CodeTokens({
  content,
  lang = Language.Generic,
  marks,
  markColor,
  wrap = false,
}: {
  content: string;
  lang?: Language;
  /** Changed-word ranges to tint over the syntax colours (word-level diff). */
  marks?: CharRange[];
  markColor?: string;
  /** Soft-wrap long lines inside fixed-width diff rows (keep false for fixed-height editors). */
  wrap?: boolean;
}) {
  const dark = useResolvedTheme() === "dark";
  const textClass = wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre";
  // Highlighting runs a global regex per call; memoize so a parent re-render
  // (or a sibling line's state change) doesn't re-tokenize this line. Diffs pass
  // no `lang` and keep the generic tokenizer (unchanged); the file viewer passes
  // the file's detected language to colour by type.
  const tokens = useMemo(() => highlight(content, dark, lang), [content, dark, lang]);
  if (tokens.length === 0) return <span data-code className={textClass}> </span>;
  if (!marks?.length) {
    return (
      <span data-code className={textClass}>
        {tokens.map((tok, i) => (
          <span key={i} style={{ color: tok.color }}>
            {tok.text}
          </span>
        ))}
      </span>
    );
  }
  // Split each syntax token at the mark boundaries so a word can carry both its
  // syntax colour and the changed-word background.
  const pieces: { text: string; color?: string; marked: boolean }[] = [];
  let offset = 0;
  for (const tok of tokens) {
    let start = 0;
    while (start < tok.text.length) {
      const at = offset + start;
      const inside = marks.find(([s, e]) => at >= s && at < e);
      const next = inside
        ? inside[1]
        : Math.min(offset + tok.text.length, ...marks.map(([s]) => s).filter((s) => s > at));
      const end = Math.min(next - offset, tok.text.length);
      pieces.push({ text: tok.text.slice(start, end), color: tok.color, marked: !!inside });
      start = end;
    }
    offset += tok.text.length;
  }
  return (
    <span data-code className={textClass}>
      {pieces.map((piece, i) => (
        <span
          key={i}
          style={{ color: piece.color, background: piece.marked ? markColor : undefined }}
          className={piece.marked ? "rounded-[2px]" : undefined}
        >
          {piece.text}
        </span>
      ))}
    </span>
  );
}
