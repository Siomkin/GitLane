// One conflict's Output editor: a numbered, syntax-highlighted backdrop with a
// transparent textarea on top (the same overlay the file editor uses). Native
// <textarea> glyphs can't be coloured per token, and WKWebView ignores Tailwind
// line-height on textareas — the overlay gives both colour and stable metrics.

import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { VirtualLines } from "@/components/ui/VirtualLines";
import { cn } from "@/lib/cn";
import { MONO_FONT } from "@/lib/ui";
import { tokenize } from "./conflictModel";
import { erasesBlankLine, typedLines } from "./three-way/blockEdits";

const LINE_H = 20;
const PAD_Y = 4;
const PAD_X = 8;
const BOX = { fontFamily: MONO_FONT, fontSize: "12px", lineHeight: `${LINE_H}px`, tabSize: 2 } as const;

export function OutputHunk({
  conflictNo,
  regionIdx,
  open,
  startNo,
  lines: value,
  onTakeBlock,
  onUndo,
  onEdit,
}: {
  /** The hunk's 1-based conflict number. Omitted for a whole-file rewrite,
   * which has no hunk identity — and so no A/B ticks to offer. */
  conflictNo?: number;
  /** Scroll anchor for the conflict nav; absent for a whole-file rewrite. */
  regionIdx?: number;
  open: boolean;
  /** Merged-file line number of the first row in this hunk. */
  startNo: number;
  /** What the hunk keeps, without line endings. */
  lines: string[];
  onTakeBlock?: (which: "a" | "b" | "both") => void;
  onUndo: () => void;
  onEdit: (lines: string[]) => void;
}) {
  const { t } = useTranslation("conflicts");
  const file = conflictNo == null;
  const taRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const text = useMemo(() => value.join("\n"), [value]);
  const lines = useMemo(() => (value.length === 0 ? [""] : value), [value]);
  const displayCount = Math.max(lines.length, open ? 3 : 1);
  const displayLines = useMemo(() => {
    const out = lines.slice();
    while (out.length < displayCount) out.push("");
    return out;
  }, [lines, displayCount]);

  const syncScroll = () => {
    const ta = taRef.current;
    if (!ta) return;
    if (backdropRef.current) {
      backdropRef.current.scrollTop = ta.scrollTop;
      backdropRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) gutterRef.current.scrollTop = ta.scrollTop;
  };

  const highlighted = text !== "";
  // The 2 is the box's own border.
  const height = displayCount * LINE_H + PAD_Y * 2 + 2;
  const lastNo = startNo + displayCount - 1;
  const gutterWidth = `${Math.max(2, String(lastNo).length)}ch`;

  return (
    <div
      data-region={regionIdx}
      data-start-no={startNo}
      className={cn(
        "mx-1.5 my-1 rounded-lg border px-2 py-1.5",
        open
          ? "border-dashed border-amber-400/60 bg-amber-50/60 dark:bg-amber-400/[0.06]"
          : "border-black/5 bg-emerald-500/[0.06] dark:border-white/10",
      )}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="truncate text-[11px] text-neutral-400 dark:text-neutral-500">
          {file
            ? t("outputHunk.mergedFile")
            : open
              ? t("outputHunk.conflictOpen", { number: conflictNo })
              : t("outputHunk.conflictResolved", { number: conflictNo })}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {onTakeBlock && (
            <>
          <button
            type="button"
            onClick={() => onTakeBlock("a")}
            className="h-5 rounded bg-[var(--accent-soft)] px-2 text-[10px] font-semibold text-[color:var(--accent)] hover:brightness-95"
          >
            {t("outputHunk.allA")}
          </button>
          <button
            type="button"
            onClick={() => onTakeBlock("b")}
            className="h-5 rounded bg-[var(--theirs-soft)] px-2 text-[10px] font-semibold text-[color:var(--theirs)] hover:brightness-95"
          >
            {t("outputHunk.allB")}
          </button>
          <button
            type="button"
            onClick={() => onTakeBlock("both")}
            className="h-5 rounded border border-black/10 px-2 text-[10px] font-semibold text-neutral-500 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5"
          >
            {t("outputHunk.both")}
          </button>
            </>
          )}
          {(!open || file) && (
            <button
              type="button"
              onClick={onUndo}
              className="h-5 rounded border border-black/10 px-2 text-[10px] font-semibold text-neutral-500 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5"
            >
              {t("outputHunk.undo")}
            </button>
          )}
        </div>
      </div>
      <div
        className="flex overflow-hidden rounded-md border border-black/5 dark:border-white/10"
        style={{ height }}
      >
        <div
          ref={gutterRef}
          aria-hidden
          className="shrink-0 select-none overflow-hidden border-r border-black/5 bg-black/[0.02] text-right tabular-nums text-neutral-400 dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-600"
          style={{ ...BOX, width: `calc(${gutterWidth} + 14px)`, padding: `${PAD_Y}px 6px` }}
        >
          <VirtualLines lines={displayLines} lineHeight={LINE_H}>
            {(i) => (i < lines.length ? startNo + i : "")}
          </VirtualLines>
        </div>
        <div className="relative min-w-0 flex-1">
          {highlighted && (
            <pre
              ref={backdropRef}
              aria-hidden
              className="pointer-events-none absolute inset-0 m-0 overflow-hidden"
              style={{ ...BOX, padding: `${PAD_Y}px ${PAD_X}px` }}
            >
              <VirtualLines lines={displayLines} lineHeight={LINE_H} tabSize={BOX.tabSize}>
                {(i) => (
                  <div className="whitespace-pre">
                    {tokenize(displayLines[i] ?? "").map((t, j) => (
                      <span key={j} className={t.cls}>
                        {t.v}
                      </span>
                    ))}
                  </div>
                )}
              </VirtualLines>
            </pre>
          )}
          <textarea
            ref={taRef}
            value={text}
            onChange={(e) => onEdit(typedLines(e.target.value, value))}
            onKeyDown={(e) => {
              if (!erasesBlankLine(e.key, value)) return;
              e.preventDefault();
              onEdit([]);
            }}
            onScroll={syncScroll}
            spellCheck={false}
            wrap="off"
            placeholder={open ? t("outputHunk.placeholder") : undefined}
            aria-label={file ? t("outputHunk.mergedFileAria") : t("outputHunk.conflictAria", { number: conflictNo })}
            className={cn(
              "absolute inset-0 resize-none overflow-auto border-0 caret-neutral-800 outline-none dark:caret-neutral-100",
              highlighted
                ? "bg-transparent text-transparent"
                : "bg-white text-neutral-700 dark:bg-neutral-900 dark:text-neutral-200",
            )}
            style={{ ...BOX, padding: `${PAD_Y}px ${PAD_X}px`, whiteSpace: "pre" }}
          />
        </div>
      </div>
    </div>
  );
}
