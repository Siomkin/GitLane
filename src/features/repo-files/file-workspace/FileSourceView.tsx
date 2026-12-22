import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "@/lib/i18n/format";
import { cn } from "@/lib/cn";
import { MONO_FONT } from "@/lib/ui";
import type { Language } from "@/lib/highlight";
import { useVirtualRows } from "@/hooks/useVirtualRows";
import { widestLineIndex } from "@/features/repo-files/format";
import { numCell } from "@/features/review/DiffBody";
import { Tokens } from "@/features/review/DiffLineText";
import { ChangeBar } from "./changeMarkers";
import { LineChange, type LineChanges } from "./lineChanges";

/** Every line is one unwrapped `leading-[20px]` row, so rows need no measuring. */
const ROW_HEIGHT = 20;
// Module constants: the virtualizer rebuilds every row whenever these change.
const estimateSize = () => ROW_HEIGHT;
const getItemKey = (index: number) => String(index);

/** Read-only, syntax-highlighted rendering of a file's text — numbered lines
 * coloured by the file's language (GL-211 view, now per-language via GL-212).
 * `shownLines` is the already-capped head; `totalLines` is the true count.
 * `changes` (working tree vs HEAD) paints the same uncommitted-change bars as
 * the editor, in a lane at the right edge of the number cell.
 *
 * Only the rows near the viewport are mounted, plus the widest line: it is the
 * one row in normal flow, so it keeps the sideways scroll width steady and gives
 * every other row (and its hover background) the same width. */
export function FileSourceView({
  shownLines,
  totalLines,
  maxRenderLines,
  lang,
  changes,
}: {
  shownLines: string[];
  totalLines: number;
  maxRenderLines: number;
  lang: Language;
  changes: LineChanges | null;
}) {
  const { t } = useTranslation("changes");
  const listRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualRows(listRef, shownLines.length, estimateSize, getItemKey);
  const widest = useMemo(() => widestLineIndex(shownLines), [shownLines]);
  // Kept in line order, so selecting text across rows copies it in order.
  const mounted = [...new Set([widest, ...virtualizer.getVirtualItems().map((item) => item.index)])].sort(
    (a, b) => a - b,
  );
  return (
    <div className="py-2 text-[12.5px] leading-[20px]" style={{ fontFamily: MONO_FONT }}>
      <div ref={listRef} className="relative w-max min-w-full" style={{ height: virtualizer.getTotalSize() }}>
        {mounted.map((i) => (
          <div
            key={i}
            data-index={i}
            className={cn(
              "flex hover:bg-black/[0.02] dark:hover:bg-white/[0.03]",
              i === widest ? "relative" : "absolute inset-x-0",
            )}
            style={{ top: i * ROW_HEIGHT, height: ROW_HEIGHT }}
          >
            <span className={`relative ${numCell}`}>
              {i + 1}
              {changes && (
                <ChangeBar tag={changes.tags[i] ?? LineChange.None} deletedAbove={changes.deletedBefore.has(i)} />
              )}
            </span>
            <span className="min-w-0 flex-1 whitespace-pre pl-3 pr-4 text-neutral-700 dark:text-neutral-300">
              <Tokens content={shownLines[i] ?? ""} lang={lang} />
            </span>
          </div>
        ))}
      </div>
      {changes?.deletedAtEnd && totalLines <= maxRenderLines && (
        // A caret at EOF when the last committed line(s) were deleted — mirrors
        // the editor's gutter. Only when the true end is actually on screen.
        <div className="flex">
          <span className={`relative ${numCell}`} style={{ height: 0 }}>
            <ChangeBar tag={LineChange.None} deletedAbove />
          </span>
          <span className="flex-1" />
        </div>
      )}
      {totalLines > maxRenderLines && (
        <div className="mx-3 mt-1 rounded-md bg-amber-500/[0.08] px-3 py-2 text-[12px] text-amber-700 dark:text-amber-300">
          {t("repoFiles.sourceTruncated", {
            shown: formatNumber(maxRenderLines),
            total: formatNumber(totalLines),
          })}
        </div>
      )}
    </div>
  );
}
