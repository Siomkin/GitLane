import type { CSSProperties } from "react";
import type { Token } from "./conflictModel";

/** Set on a scroll container: the text width of its widest line number, which
 * the rows' number column grows to fit. `ch` resolves in each row's own font. */
export const lineNoWidth = (lastNo: number) =>
  ({ "--line-no": `${String(lastNo).length}ch` }) as CSSProperties;

/** Renders one code line's tokenized content (the colored spans). The caller
 * owns the row grid + line-number gutter; this is just the text column. */
export const Tokens = ({ tokens }: { tokens: Token[] }) => (
  <span data-code className="whitespace-pre pl-2 pr-4">
    {tokens.map((t, i) => (
      <span key={i} className={t.cls}>
        {t.v}
      </span>
    ))}
  </span>
);
