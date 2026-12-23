// The text of one wrapped diff line, with the cap that keeps a very long one
// from blocking the webview.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CodeTokens } from "@/components/ui/CodeTokens";
import type { Language } from "@/lib/highlight";
import type { CharRange } from "@/lib/wordDiff";

/** Characters of one wrapped line laid out up front. Row virtualization cannot
 * window inside a line, and laying out a minified bundle's single multi-megabyte
 * line blocks the webview for seconds — even as one uncoloured text node. */
export const LINE_PREVIEW_CHARS = 10_000;

/** One wrapped diff line, cut at {@link LINE_PREVIEW_CHARS} with a button that
 * doubles what is shown. */
export function DiffLineText({
  content,
  lang,
  marks,
  markColor,
}: {
  content: string;
  lang?: Language;
  marks?: CharRange[];
  markColor?: string;
}) {
  const { t } = useTranslation("review");
  // Tied to `content`, so a row reused for another file starts cut again.
  const [shown, setShown] = useState({ content, limit: LINE_PREVIEW_CHARS });
  const limit = shown.content === content ? shown.limit : LINE_PREVIEW_CHARS;
  return (
    <>
      <CodeTokens content={content.slice(0, limit)} lang={lang} marks={marks} markColor={markColor} wrap />
      {content.length > limit && (
        <button
          type="button"
          onClick={() => setShown({ content, limit: limit * 2 })}
          className="block text-[11.5px] font-medium text-[color:var(--accent)] hover:underline"
        >
          {/* App.css's `button { font-family: inherit }` beats a font class on the button. */}
          <span className="font-sans">{t("diff.showMoreOfLine")}</span>
        </button>
      )}
    </>
  );
}
