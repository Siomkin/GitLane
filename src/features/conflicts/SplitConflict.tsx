import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { VirtualLines } from "@/components/ui/VirtualLines";
import { cn } from "@/lib/cn";
import { tokenize, type LineEditor } from "./conflictModel";
import { lineNoWidth, Tokens } from "./ConflictLine";
import { OutputHunk } from "./OutputHunk";
import { groupOutputBlocks } from "./outputBlocks";
import { LINE_H, NUM, Pane, type Side } from "./SplitPane";

const ChevronIcon = ({ dir }: { dir: "up" | "down" }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-3 w-3">
    <path d={dir === "up" ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
  </svg>
);

/** Prev/next conflict nav-button classes — state-free. */
const navBtn = (enabled: boolean) =>
  cn(
    "grid h-5 w-5 place-items-center rounded border border-black/10 text-neutral-500 dark:border-white/10 dark:text-neutral-300",
    enabled ? "hover:bg-black/5 dark:hover:bg-white/5" : "cursor-not-allowed opacity-40",
  );

// Smoothly bring a conflict block to the centre of every scroll pane. jsdom has
// no layout engine and throws on scrollIntoView, so the call is guarded for tests.
const revealRegion = (refs: RefObject<HTMLDivElement | null>[], regionIdx: number, smooth: boolean) => {
  refs.forEach((ref) => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-region="${regionIdx}"]`);
    if (!el || typeof el.scrollIntoView !== "function") return;
    try {
      el.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
    } catch {
      /* scrollIntoView is unimplemented under jsdom */
    }
  });
};

/** The whole-file Output editor: its lines and the two things to do to them. */
export interface FileEdit {
  lines: string[];
  onEdit: (lines: string[]) => void;
  onUndo: () => void;
}

const OUT_ROW = "grid grid-cols-[max(40px,calc(var(--line-no)+6px))_1fr] items-center font-mono text-[12px] leading-[20px]";

export const SplitConflict = ({
  editor,
  oursSub,
  theirsSub,
  onToggleLine,
  onSetBlock,
  onTakeBlock,
  onSelectAll,
  onUndo,
  onEditOutput,
  fileEdit,
}: {
  editor: LineEditor;
  oursSub: string;
  theirsSub: string;
  onToggleLine: (regionIdx: number, side: Side, lineIdx: number) => void;
  onSetBlock: (regionIdx: number, side: Side, on: boolean) => void;
  onTakeBlock: (regionIdx: number, which: "a" | "b" | "both") => void;
  onSelectAll: (side: Side, on: boolean) => void;
  onUndo: (regionIdx: number) => void;
  onEditOutput: (regionIdx: number, lines: string[]) => void;
  /** Present when the whole file was rewritten and can't be shown hunk by hunk. */
  fileEdit?: FileEdit | null;
}) => {
  const { t } = useTranslation("conflicts");
  const aRef = useRef<HTMLDivElement>(null);
  const bRef = useRef<HTMLDivElement>(null);
  const outRef = useRef<HTMLDivElement>(null);
  // The raw focused-hunk ordinal. It can fall out of range when the conflict
  // count shrinks (see `activeInRange` below) — display and navigation must read
  // `activeInRange`, never this, or the counter reads "conflict 2 of 1".
  const [active, setActive] = useState(0);

  const outBlocks = useMemo(() => groupOutputBlocks(editor.outRows), [editor.outRows]);
  // The ordered conflict hunks (by region index) and which remain unresolved.
  const { order, unresolved } = useMemo(() => {
    const order: number[] = [];
    const unresolved = new Set<number>();
    for (const b of outBlocks) {
      if (b.kind !== "hunk") continue;
      order.push(b.regionIdx);
      if (b.open) unresolved.add(b.regionIdx);
    }
    return { order, unresolved };
  }, [outBlocks]);
  const total = order.length;

  // The conflict count can shrink while this file stays mounted (an external
  // edit or watcher refresh re-derives outRows), so the raw `active` index can
  // fall out of range. Clamp during render rather than correcting it in an
  // effect: the counter and nav never point at a hunk that no longer exists,
  // and because the raw index is preserved, a count that grows back (e.g. a hunk
  // re-conflicts) restores the user's position instead of pinning it low.
  //
  // The restore is counter/nav only — a refresh never auto-scrolls the panes
  // (the GL-179 landing contract; the viewport re-syncs on the next prev/next).
  // And `active` is an ordinal, not a hunk identity: if a refresh reorders hunks,
  // the restored index tracks position, not the same conflict.
  const activeInRange = Math.min(active, Math.max(total - 1, 0));

  const reveal = useCallback(
    (i: number, smooth: boolean) => {
      const regionIdx = order[i];
      if (regionIdx == null) return;
      revealRegion([aRef, bRef, outRef], regionIdx, smooth);
    },
    [order],
  );

  // On open (a fresh file mounts this editor) jump to the first still-unresolved
  // conflict so the user lands on work to do rather than the top of the file.
  // The landing is captured once per mounted file (the workspace remounts this
  // editor per file via key=path) — a refresh that re-derives the rows while the
  // same file stays mounted must NOT move the user (see SplitConflict.test.tsx).
  const [landing] = useState(() => {
    if (total === 0) return null;
    const firstOpen = order.findIndex((idx) => unresolved.has(idx));
    const start = firstOpen >= 0 ? firstOpen : 0;
    const regionIdx = order[start];
    return regionIdx == null ? null : { start, regionIdx };
  });
  useEffect(() => {
    if (!landing) return;
    setActive(landing.start);
    const raf = requestAnimationFrame(() =>
      revealRegion([aRef, bRef, outRef], landing.regionIdx, false),
    );
    return () => cancelAnimationFrame(raf);
  }, [landing]);

  const go = (delta: number) => {
    const next = Math.min(Math.max(activeInRange + delta, 0), Math.max(total - 1, 0));
    setActive(next);
    reveal(next, true);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
      <div className="flex min-h-0 flex-[1.1] gap-2">
        <Pane
          side="a"
          title={t("inline.currentOurs")}
          sub={oursSub}
          rows={editor.aRows}
          all={editor.aAll}
          scrollRef={aRef}
          onToggleLine={onToggleLine}
          onSetBlock={onSetBlock}
          onSelectAll={onSelectAll}
        />
        <Pane
          side="b"
          title={t("inline.incomingTheirs")}
          sub={theirsSub}
          rows={editor.bRows}
          all={editor.bAll}
          scrollRef={bRef}
          onToggleLine={onToggleLine}
          onSetBlock={onSetBlock}
          onSelectAll={onSelectAll}
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-black/5 dark:border-white/10">
        <div className="flex h-8 shrink-0 items-center gap-2 border-b border-black/5 px-2.5 dark:border-white/5">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-3.5 w-3.5 text-neutral-400">
            <path d="M4 6h16M4 12h16M4 18h10" />
          </svg>
          <span className="text-[11.5px] font-semibold text-neutral-700 dark:text-neutral-200">{t("split.output")}</span>
          <span className="hidden text-[10.5px] text-neutral-400 lg:inline">
            {t("split.outputHint")}
          </span>
          {total > 0 && (
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <span
                aria-live="polite"
                className="text-[10.5px] font-medium tabular-nums text-neutral-400"
              >
                {t("split.conflictCounter", { current: activeInRange + 1, total })}
              </span>
              <button type="button"
                onClick={() => go(-1)}
                disabled={activeInRange === 0}
                aria-label={t("split.previousConflict")}
                className={navBtn(activeInRange > 0)}
              >
                <ChevronIcon dir="up" />
              </button>
              <button type="button"
                onClick={() => go(1)}
                disabled={activeInRange >= total - 1}
                aria-label={t("split.nextConflict")}
                className={navBtn(activeInRange < total - 1)}
              >
                <ChevronIcon dir="down" />
              </button>
            </div>
          )}
        </div>
        <div ref={outRef} className="flex-1 overflow-auto py-1" style={lineNoWidth(editor.outRows.length)}>
          {fileEdit ? (
            <OutputHunk
              open={false}
              startNo={1}
              lines={fileEdit.lines}
              onUndo={fileEdit.onUndo}
              onEdit={fileEdit.onEdit}
            />
          ) : (
            // One child, so each run of lines watches one element for shifts instead of every block.
            <div>
              {outBlocks.map((block, k) =>
                block.kind === "hunk" ? (
                  <OutputHunk
                    key={k}
                    conflictNo={block.conflictNo}
                    regionIdx={block.regionIdx}
                    open={block.open}
                    startNo={block.startNo}
                    lines={block.lines}
                    onTakeBlock={(which) => onTakeBlock(block.regionIdx, which)}
                    onUndo={() => onUndo(block.regionIdx)}
                    onEdit={(lines) => onEditOutput(block.regionIdx, lines)}
                  />
                ) : (
                  <VirtualLines key={k} lines={block.lines} lineHeight={LINE_H}>
                    {(i) => (
                      <div className={OUT_ROW}>
                        <span className={NUM}>{block.startNo + i}</span>
                        <span className="whitespace-pre pl-1 pr-2">
                          <Tokens tokens={tokenize(block.lines[i] ?? "")} />
                        </span>
                      </div>
                    )}
                  </VirtualLines>
                ),
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
