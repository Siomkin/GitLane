import { memo, useDeferredValue, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useVirtualizer } from "@tanstack/react-virtual";
import { MountedLines } from "@/components/ui/VirtualLines";
import { WarningIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import type { Language } from "@/lib/highlight";
import { isMac } from "@/lib/platform";
import { SHORTCUTS, ShortcutId, matchesEvent } from "@/lib/shortcuts";
import { toLf } from "@/lib/lineEndings";
import { MONO_FONT } from "@/lib/ui";
import { widestLineIndex } from "@/lib/widestLine";
import { CodeTokens } from "@/components/ui/CodeTokens";
import { rulerMarksFrom } from "./changeMarks";
import { ChangeBar, OverviewRuler } from "./changeMarkers";
import {
  computeLineChangesText,
  countLines,
  FILE_VIEW_MAX_LINES,
  LineChange,
  type LineChanges,
} from "./lineChanges";

/** The in-app edit surface: a transparent `<textarea>` laid over a syntax-
 * highlighted backdrop, with a scroll-synced line-number gutter — so editing
 * shows the same numbered, colour-by-language rows as the read-only Source view.
 * The textarea owns the caret, selection, and scrolling; the backdrop (built
 * from the same per-line `Tokens`) and the gutter are driven from its scroll
 * offset, and both only mount the lines near its viewport. ⌘S / Ctrl-S saves
 * (bound to `window` only while mounted, so it doesn't collide with other
 * shortcuts once the viewer closes).
 *
 * Very large files (over the highlight cap) fall back to a plain textarea:
 * splitting and diffing a huge buffer would jank on every keystroke.
 *
 * A `<textarea>` normalizes CRLF to LF, so the draft is always LF: the store
 * writes a CRLF file back as CRLF on save (`lib/lineEndings`), and files with
 * mixed endings are not editable at all. */

const SAVE = SHORTCUTS.find((s) => s.id === ShortcutId.EditorSave);

export const LINE_H = 20;
const TAB_SIZE = 2;
/** Lines mounted beyond each edge of the viewport. Generous, because the
 * textarea's own text is transparent: an unmounted line reads as missing. */
const OVERSCAN = 30;
/** Viewport assumed until the textarea is measured. */
const INITIAL_RECT = { width: 0, height: 1000 };
const estimateSize = () => LINE_H;
const PAD_Y = 8; // px — vertical padding shared by textarea, backdrop, and gutter
/** Text box metrics shared verbatim by the textarea and the backdrop so their
 * glyphs land on the same pixels (any drift misaligns the highlight). */
export const BOX = { fontFamily: MONO_FONT, fontSize: "12.5px", lineHeight: `${LINE_H}px`, tabSize: TAB_SIZE } as const;
const PAD_L = 12; // px — horizontal padding shared by textarea and each backdrop row
const PAD_R = 16;
const CODE_PAD = `${PAD_Y}px ${PAD_R}px ${PAD_Y}px ${PAD_L}px`;

/** One backdrop row. Memoized on its own text so a keystroke only re-tokenizes
 * the edited line, not every line in the file. Horizontal padding lives on the
 * row (not `<pre>`) so changed-line highlights span edge-to-edge without gaps. */
const BackdropLine = memo(function BackdropLine({ content, lang, changed }: { content: string; lang: Language; changed?: boolean }) {
  return (
    <div
      className={cn("whitespace-pre", changed && "bg-emerald-500/15")}
      style={{ height: LINE_H, paddingLeft: PAD_L, paddingRight: PAD_R }}
    >
      <CodeTokens content={content} lang={lang} />
    </div>
  );
});

/** Width of the change-bar lane at the right edge of the gutter — numbers are
 * padded clear of it so a bar never overlaps a digit. */
const BAR_LANE = 11; // px

/** The line-number column, with a per-line uncommitted-change bar in a lane on
 * its right edge (added/modified) and a caret where baseline lines were deleted.
 * The far-right overview ruler mirrors these for whole-file navigation. */
function Gutter({ count, mounted, changes }: { count: number; mounted: number[]; changes: LineChanges | null }) {
  return (
    <>
      <MountedLines count={count} lineHeight={LINE_H} mounted={mounted}>
        {(i) => (
          <div className="relative" style={{ height: LINE_H, paddingRight: BAR_LANE }}>
            {i + 1}
            {changes && (
              <ChangeBar tag={changes.tags[i] ?? LineChange.None} deletedAbove={changes.deletedBefore.has(i)} />
            )}
          </div>
        )}
      </MountedLines>
      {changes?.deletedAtEnd && (
        <div className="relative" style={{ height: 0 }}>
          <ChangeBar tag={LineChange.None} deletedAbove />
        </div>
      )}
    </>
  );
}

export function FileEditor({
  draft,
  dirty,
  saving,
  error,
  lang,
  baseline,
  onChange,
  onSave,
  alignment,
  onScroll,
}: {
  alignment?: LineChanges | null;
  onScroll?: (top: number, left: number) => void;
  draft: string;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  lang: Language;
  /** Committed (HEAD) text for the uncommitted-change gutter markers; null =
   * nothing to diff against (untracked/binary/oversized). */
  baseline: string | null;
  onChange: (text: string) => void;
  onSave: () => void;
}) {
  const { t } = useTranslation("changes");
  const taRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    // React creates the textarea with its text already inside, which makes WebKit
    // take seconds per selection query in large files (Cmd+A hang, #804).
    // Reassigning the same text after mount avoids it.
    const text = ta.value;
    ta.value = "";
    ta.value = text;
    ta.setSelectionRange(0, 0);
    ta.focus();
  }, []);

  // Keep the latest dirty/saving + onSave in refs so the window handler can read
  // them without re-subscribing on every keystroke. Updated in an effect (not
  // during render) so render stays pure — a keydown only fires after commit, so
  // the refs are always current by the time it reads them.
  const canSave = useRef(false);
  const save = useRef(onSave);
  useEffect(() => {
    canSave.current = dirty && !saving;
    save.current = onSave;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Matched through the registry, like every shortcut, so
      // it works on any layout and uses only this platform's modifier.
      if (SAVE && matchesEvent(SAVE, e, isMac)) {
        // Only claim the shortcut when there's actually something to save.
        if (!canSave.current) return;
        e.preventDefault();
        save.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const lineCount = useMemo(() => countLines(draft), [draft]);
  const highlighted = lineCount <= FILE_VIEW_MAX_LINES;
  const lines = useMemo(() => (highlighted ? draft.split("\n") : []), [draft, highlighted]);
  const widest = useMemo(() => widestLineIndex(lines, TAB_SIZE), [lines]);
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => taRef.current,
    estimateSize,
    overscan: OVERSCAN,
    initialRect: INITIAL_RECT,
    // Mount new rows in the same frame as the scroll, or a fast fling shows blanks.
    useFlushSync: true,
  });
  const mounted = virtualizer.getVirtualItems().map((item) => item.index);
  const gutterWidth = `${Math.max(2, String(lineCount).length)}ch`;

  // Uncommitted-change markers vs the committed baseline. Deferred so the diff
  // runs at low priority and never delays a keystroke; computed straight from the
  // (deferred) draft text (counts lines before splitting, so a newline-dense file
  // can't allocate before the cap rejects it) and only when highlighting is on.
  const deferredDraft = useDeferredValue(draft);
  const computed = useMemo(
    () => (highlighted ? computeLineChangesText(baseline == null ? null : toLf(baseline), deferredDraft) : null),
    [highlighted, baseline, deferredDraft],
  );
  const changes = alignment === undefined ? computed : alignment;
  // Ruler denominator comes from the SAME deferred snapshot as `changes`, so the
  // marks stay internally consistent while the deferred diff trails live typing.
  const deferredLineCount = useMemo(() => countLines(deferredDraft), [deferredDraft]);

  const rulerMarks = useMemo(() => rulerMarksFrom(changes, deferredLineCount), [changes, deferredLineCount]);

  // The textarea is the only scrollable/interactive layer; mirror its offset onto
  // the (overflow-hidden) backdrop and gutter imperatively so they never wait for
  // the React render that mounts the next lines.
  const syncScroll = () => {
    const ta = taRef.current;
    if (!ta) return;
    if (backdropRef.current) {
      backdropRef.current.scrollTop = ta.scrollTop;
      backdropRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) gutterRef.current.scrollTop = ta.scrollTop;
    onScroll?.(ta.scrollTop, ta.scrollLeft);
  };

  // Scroll so the line at `fraction` of the file is centred in the viewport
  // (overview-ruler click-to-jump). Maps against the last 0-based line so a
  // bottom-edge click lands on the final line, not one past it.
  const jumpToFraction = (fraction: number) => {
    const ta = taRef.current;
    if (!ta) return;
    const targetLine = Math.round(fraction * Math.max(0, lineCount - 1));
    ta.scrollTop = Math.max(0, targetLine * LINE_H - ta.clientHeight / 2);
    // Setting scrollTop doesn't synchronously fire onScroll, so mirror the
    // offset onto the gutter/backdrop now (the scrollTop read is post-clamp).
    syncScroll();
    ta.focus();
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {error && (
        <div className="flex shrink-0 items-center gap-2 border-b border-rose-500/20 bg-rose-500/[0.08] px-3 py-2 text-[12px] text-rose-700 dark:text-rose-300">
          <WarningIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {highlighted && (
          <div
            ref={gutterRef}
            aria-hidden
            className="shrink-0 select-none overflow-hidden border-r border-black/5 bg-black/[0.015] text-right tabular-nums text-neutral-400 dark:border-white/5 dark:bg-white/[0.02] dark:text-neutral-600"
            // No right padding: the change-bar lane sits flush against the code
            // edge; each row reserves `BAR_LANE` on its right so digits clear it.
            style={{ ...BOX, width: `calc(${gutterWidth} + 12px + ${BAR_LANE}px)`, padding: `${PAD_Y}px 0 ${PAD_Y}px 12px` }}
          >
            <Gutter count={lineCount} mounted={mounted} changes={changes} />
          </div>
        )}

        <div className="relative min-w-0 flex-1">
          {highlighted && (
            <pre
              ref={backdropRef}
              aria-hidden
              className="pointer-events-none absolute inset-0 m-0 overflow-hidden text-neutral-700 dark:text-neutral-300"
              style={{ ...BOX, padding: `${PAD_Y}px 0` }}
            >
              <MountedLines count={lines.length} lineHeight={LINE_H} mounted={mounted} widest={widest}>
                {(i) => (
                  <BackdropLine content={lines[i] ?? ""} lang={lang} changed={!!alignment?.tags[i] && alignment.tags[i] !== LineChange.None} />
                )}
              </MountedLines>
            </pre>
          )}

          <textarea
            ref={taRef}
            value={draft}
            onChange={(e) => onChange(e.target.value)}
            onScroll={syncScroll}
            // Freeze the buffer during the write so keystrokes can't outrace the
            // save and be lost when the saved draft is republished as the baseline.
            readOnly={saving}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            // `wrap="off"` (not just CSS) is what actually stops the textarea
            // wrapping, so long lines scroll horizontally in lockstep with the
            // no-wrap backdrop instead of drifting out of alignment.
            wrap="off"
            aria-label={t("repoFiles.fileContentsAria")}
            className={cn(
              "absolute inset-0 resize-none overflow-auto border-0 bg-transparent caret-neutral-800 outline-none dark:caret-neutral-100",
              // Hide the textarea's own glyphs so the coloured backdrop shows
              // through; the caret and selection stay visible.
              highlighted ? "text-transparent" : "text-neutral-700 dark:text-neutral-200",
            )}
            style={{ ...BOX, padding: highlighted ? CODE_PAD : `${PAD_Y}px 12px`, whiteSpace: "pre" }}
          />
        </div>

        {highlighted && rulerMarks.length > 0 && <OverviewRuler marks={rulerMarks} onJump={jumpToFraction} />}
      </div>
    </div>
  );
}
